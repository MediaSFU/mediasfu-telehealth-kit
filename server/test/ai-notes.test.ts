import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.ts';
import { createStore } from '../src/store.ts';
import { createMediaSFUClient } from '../src/mediasfu.ts';
import { readConfig } from '../src/config.ts';
import { extractVisitNote } from '../src/scribe.ts';
import type { RoomNote } from '../src/mediasfu.ts';
import type { AuditEntry, RoomEvent, Visit } from '../src/types.ts';
import { callApi, portOf, type CallOptions } from './client.ts';

const scribeDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scribe');
const exampleMarkdown = fs.readFileSync(path.join(scribeDir, 'example-output.md'), 'utf8');

// A stand-in for MediaSFU: POST /v1/rooms/ (create/join) and GET /v1/rooms/notes (the finished AI note).
const noteRequests: { auth: string | undefined; roomName: string | null; sessionId: string | null }[] = [];
const notesByRoom = new Map<string, Partial<RoomNote>>();
let roomCounter = 0;
const stub = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  const url = new URL(req.url ?? '/', 'http://stub');
  if (req.method === 'GET' && url.pathname === '/v1/rooms/notes') {
    noteRequests.push({ auth: req.headers.authorization, roomName: url.searchParams.get('roomName'), sessionId: url.searchParams.get('sessionId') });
    const note = notesByRoom.get(url.searchParams.get('roomName') ?? '');
    if (!note) { res.statusCode = 404; return res.end(JSON.stringify({ success: false, error: 'AI note not found' })); }
    return res.end(JSON.stringify({ success: true, note }));
  }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const payload = JSON.parse(body);
    roomCounter += 1;
    res.end(JSON.stringify({
      success: true,
      roomName: payload.action === 'create' ? `pmnotes${String(roomCounter).padStart(4, '0')}` : payload.meetingID,
      secret: crypto.randomBytes(32).toString('hex'),
      link: 'https://media.example.test',
    }));
  });
});

let server: http.Server;
let base: string;
let app: ReturnType<typeof createApp>;
let deskToken: string;
const webhookSecret = 'w'.repeat(40);
const apiKey = 'k'.repeat(64);

before(async () => {
  await new Promise<void>((r) => stub.listen(0, r));
  const stubBase = `http://127.0.0.1:${portOf(stub)}`;
  const { config, problems } = readConfig({
    MEDIASFU_API_USERNAME: 'clinicuser',
    MEDIASFU_API_KEY: apiKey,
    MEDIASFU_ROOMS_ENDPOINT: 'https://placeholder.invalid/v1/rooms/',
    KIT_SIGNING_SECRET: 's'.repeat(40),
    CLINIC_DESK_PASSCODE: 'desk-passcode',
    MEDIASFU_WEBHOOK_URL: 'https://clinic.example.test/webhooks/mediasfu',
    MEDIASFU_WEBHOOK_SECRET: webhookSecret,
    MEDIASFU_SCRIBE_CONFIG: 'telehealth-scribe',
  });
  assert.deepEqual(problems, []);
  assert.equal(config.notesEndpoint, 'https://placeholder.invalid/v1/rooms/notes');
  config.roomsEndpoint = `${stubBase}/v1/rooms/`;
  config.notesEndpoint = `${stubBase}/v1/rooms/notes`;
  app = createApp({ config, store: createStore(null), mediasfu: createMediaSFUClient(config) });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${portOf(server)}`;
  deskToken = (await api('POST', '/api/desk/session', { body: { passcode: 'desk-passcode', staffName: 'Front desk' } })).body.token;
});

after(() => { server?.close(); stub.close(); });

const api = (method: string, path: string, options?: CallOptions) => callApi(base, method, path, options);

/** Books a visit, consents and admits it; returns { visitId, roomName }. */
const visitInConsult = async (): Promise<{ visitId: string; roomName: string }> => {
  const booked = await api('POST', '/api/visits', { token: deskToken, body: { patientName: 'Asha', doctorName: 'Dr Rao' } });
  const { visit, patientToken } = booked.body;
  const template = await api('GET', '/api/consent-template');
  await api('POST', `/api/visits/${visit.id}/consent`, { token: patientToken, body: { consult: true, recording: true, version: template.body.version } });
  const admitted = await api('POST', `/api/visits/${visit.id}/admit`, { token: deskToken });
  return { visitId: visit.id, roomName: admitted.body.roomName };
};

const sendWebhook = async (payload: RoomEvent, secret = webhookSecret) => {
  const raw = JSON.stringify(payload);
  const signature = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const res = await api('POST', '/webhooks/mediasfu', { body: raw, headers: { 'x-webhook-signature': signature, 'x-webhook-event': payload.event } });
  await app.locals.idle();
  return res;
};

const notesCompleted = (roomName: string, sessionId: string, data: RoomEvent['data'] = {}): RoomEvent => ({
  id: `notes.completed:${roomName}:${sessionId}`,
  event: 'notes.completed',
  roomName,
  timestamp: new Date().toISOString(),
  data: { sessionId, status: 'generated', notesAvailable: true, transcriptCount: 12, targetLanguage: 'en',
    finalizedAt: new Date().toISOString(), fetch: { method: 'GET', path: `/v1/rooms/notes?roomName=${roomName}&sessionId=${sessionId}` }, ...data },
});

test('notes.completed loads the AI scribe JSON into the visit as a draft, without copy-paste', async () => {
  const { visitId, roomName } = await visitInConsult();
  notesByRoom.set(roomName, { roomName, sessionId: 'sess-1', finalizedAt: '2026-10-13T10:00:00.000Z', notesMarkdown: exampleMarkdown });

  const res = await sendWebhook(notesCompleted(roomName, 'sess-1'));
  assert.equal(res.status, 200);

  const fetchCall = noteRequests.find((r) => r.roomName === roomName);
  assert.ok(fetchCall);
  assert.equal(fetchCall.auth, `Bearer clinicuser:${apiKey}`, 'the note is fetched with the account API key');
  assert.equal(fetchCall.sessionId, 'sess-1');

  const note = await api('GET', `/api/visits/${visitId}/note`, { token: deskToken });
  assert.equal(note.body.summary.chiefComplaint, 'Fever and body ache for 3 days.');
  assert.equal(note.body.review.status, 'draft');

  const draft = await api('GET', `/api/visits/${visitId}/ai-draft`, { token: deskToken });
  assert.equal(draft.body.status, 'loaded');
  assert.equal(draft.body.sessionId, 'sess-1');
  assert.match(draft.body.markdown, /Chief complaint/);

  // The desk list shows the status only, and the audit trail never holds note text.
  const list = await api('GET', '/api/visits', { token: deskToken });
  const listed = list.body.visits.find((v: Visit) => v.id === visitId);
  assert.deepEqual(Object.keys(listed.aiDraft).sort(), ['receivedAt', 'sessionId', 'status']);
  const audit = await api('GET', `/api/visits/${visitId}/audit`, { token: deskToken });
  assert.ok(audit.body.entries.some((e: AuditEntry) => e.action === 'ai_draft.loaded'));
  assert.equal(JSON.stringify(audit.body).includes('Paracetamol'), false);

  // A retry of the same event is acknowledged without fetching again.
  const before = noteRequests.length;
  assert.equal((await sendWebhook(notesCompleted(roomName, 'sess-1'))).status, 200);
  assert.equal(noteRequests.length, before);
});

test('an AI draft never overwrites a note the doctor saved; it waits for the doctor', async () => {
  const { visitId, roomName } = await visitInConsult();
  const empty = (await api('GET', `/api/visits/${visitId}/note`, { token: deskToken })).body;
  const mine = { ...empty, summary: { ...empty.summary, chiefComplaint: 'Typed by the doctor' } };
  assert.equal((await api('PUT', `/api/visits/${visitId}/note`, { token: deskToken, body: mine })).status, 200);

  notesByRoom.set(roomName, { roomName, sessionId: 'sess-2', notesMarkdown: exampleMarkdown });
  await sendWebhook(notesCompleted(roomName, 'sess-2'));

  assert.equal((await api('GET', `/api/visits/${visitId}/note`, { token: deskToken })).body.summary.chiefComplaint, 'Typed by the doctor');
  const draft = await api('GET', `/api/visits/${visitId}/ai-draft`, { token: deskToken });
  assert.equal(draft.body.status, 'ready');
  assert.equal(draft.body.note.summary.chiefComplaint, 'Fever and body ache for 3 days.');
  assert.equal(draft.body.note.review.status, 'draft');
});

test('a signed note is never touched by a late AI draft', async () => {
  const { visitId, roomName } = await visitInConsult();
  const empty = (await api('GET', `/api/visits/${visitId}/note`, { token: deskToken })).body;
  await api('PUT', `/api/visits/${visitId}/note`, { token: deskToken, body: empty });
  await api('POST', `/api/visits/${visitId}/note/sign`, { token: deskToken, body: { signedBy: 'Dr Rao', registrationNumber: 'KMC 1' } });

  notesByRoom.set(roomName, { roomName, sessionId: 'sess-3', notesMarkdown: exampleMarkdown });
  await sendWebhook(notesCompleted(roomName, 'sess-3'));
  const note = (await api('GET', `/api/visits/${visitId}/note`, { token: deskToken })).body;
  assert.equal(note.review.status, 'signed');
  assert.equal(note.summary.chiefComplaint, '');
  assert.equal((await api('GET', `/api/visits/${visitId}/ai-draft`, { token: deskToken })).body.status, 'ignored_signed');
});

test('a note without a valid JSON block is kept as Markdown for the doctor to read', async () => {
  const { visitId, roomName } = await visitInConsult();
  notesByRoom.set(roomName, { roomName, sessionId: 'sess-4', notesMarkdown: '**Chief complaint**\nCough.\n\n```json\n{ "schema": "wrong" }\n```' });
  await sendWebhook(notesCompleted(roomName, 'sess-4'));
  const draft = (await api('GET', `/api/visits/${visitId}/ai-draft`, { token: deskToken })).body;
  assert.equal(draft.status, 'invalid');
  assert.ok(draft.errors.length > 0);
  assert.match(draft.markdown, /Cough/);
  assert.equal((await api('GET', `/api/visits/${visitId}/note`, { token: deskToken })).body.summary.chiefComplaint, '', 'no note is made up');
});

test('events without an available note, forged events and unknown rooms do not fetch', async () => {
  const { visitId, roomName } = await visitInConsult();
  notesByRoom.set(roomName, { roomName, sessionId: 'sess-5', notesMarkdown: exampleMarkdown });
  const before = noteRequests.length;

  await sendWebhook(notesCompleted(roomName, 'sess-5', { status: 'failed', notesAvailable: false }));
  assert.equal((await sendWebhook(notesCompleted(roomName, 'sess-5'), 'x'.repeat(40))).status, 401);
  await sendWebhook(notesCompleted('pmsomeoneelse', 'sess-x'));
  assert.equal(noteRequests.length, before);

  const audit = (await api('GET', `/api/visits/${visitId}/audit`, { token: deskToken })).body.entries;
  assert.ok(audit.some((e: AuditEntry) => e.action === 'notes.completed' && e.notesStatus === 'failed'));
});

test('the desk can fetch the AI draft by hand when no webhook arrives', async () => {
  const { visitId, roomName } = await visitInConsult();
  const notReady = await api('POST', `/api/visits/${visitId}/ai-draft/fetch`, { token: deskToken });
  assert.equal(notReady.status, 200);
  assert.equal(notReady.body.status, 'not_ready');

  notesByRoom.set(roomName, { roomName, sessionId: 'sess-6', notesMarkdown: exampleMarkdown });
  const loaded = await api('POST', `/api/visits/${visitId}/ai-draft/fetch`, { token: deskToken });
  assert.equal(loaded.body.status, 'loaded');
  assert.equal(noteRequests.at(-1)?.sessionId, null, 'a manual fetch asks for the latest note of the room');
  assert.equal((await api('GET', `/api/visits/${visitId}/note`, { token: deskToken })).body.summary.assessment, 'Likely viral fever.');

  // A webhook for the same session after a manual fetch does not fetch again.
  const before = noteRequests.length;
  await sendWebhook(notesCompleted(roomName, 'sess-6'));
  assert.equal(noteRequests.length, before);
});

test('extractVisitNote takes the last json block and always returns a draft', () => {
  const signedJson = exampleMarkdown.replace('"review": { "status": "draft" }', '"review": { "status": "signed", "signedBy": "AI", "signedAt": "now" }');
  const text = `Example: \`\`\`json\n{"not":"this"}\n\`\`\`\n\n${signedJson}`;
  const { note, errors } = extractVisitNote(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(note?.review, { status: 'draft' }, 'the model can never sign a note');
  assert.equal(extractVisitNote('no json here').note, null);
  assert.equal(extractVisitNote('').note, null);
});

test('the notes endpoint follows the rooms endpoint unless set', () => {
  const env = { KIT_SIGNING_SECRET: 's'.repeat(40), CLINIC_DESK_PASSCODE: 'desk-passcode', MEDIASFU_MOCK: '1' };
  assert.equal(readConfig({ ...env, MEDIASFU_ROOMS_ENDPOINT: 'https://mediasfu.com/v1/rooms' }).config.notesEndpoint, 'https://mediasfu.com/v1/rooms/notes');
  assert.equal(readConfig({ ...env, MEDIASFU_NOTES_ENDPOINT: 'https://notes.example.test/x' }).config.notesEndpoint, 'https://notes.example.test/x');
});

test('the note client refuses a different room or session without importing its text', async () => {
  const clientConfig = { ...readConfig({ MEDIASFU_MOCK: '1' }).config, mock: false };
  for (const note of [
    { roomName: 'otherroom', sessionId: 'expected' },
    { roomName: 'myroom', sessionId: 'other-session' },
    { roomName: 'myroom' },
  ]) {
    const client = createMediaSFUClient(clientConfig, async () =>
      Response.json({ success: true, note: { ...note, notesMarkdown: exampleMarkdown } }));
    await assert.rejects(client.fetchRoomNote({ roomName: 'myroom', sessionId: 'expected' }), /identity/i);
  }
});

test('a finalized zero-transcript artifact is distinct from a pending note and never becomes a clinical draft', async () => {
  const { visitId, roomName } = await visitInConsult();
  notesByRoom.set(roomName, { roomName, sessionId: 'empty-1', transcriptCount: 0, notesMarkdown: exampleMarkdown });
  const result = await api('POST', `/api/visits/${visitId}/ai-draft/fetch`, { token: deskToken });
  assert.equal(result.body.status, 'no_transcript');
  assert.equal((await api('GET', `/api/visits/${visitId}/note`, { token: deskToken })).body.summary.chiefComplaint, '');
});

test('declining recording and AI notes prevents a scribe fetch even if a webhook says notes are available', async () => {
  const booked = await api('POST', '/api/visits', { token: deskToken, body: { patientName: 'Asha', doctorName: 'Dr Rao' } });
  const { visit, patientToken } = booked.body;
  const template = await api('GET', '/api/consent-template');
  await api('POST', `/api/visits/${visit.id}/consent`, { token: patientToken,
    body: { consult: true, recording: false, version: template.body.version } });
  const admitted = await api('POST', `/api/visits/${visit.id}/admit`, { token: deskToken });
  const roomName = admitted.body.roomName;
  notesByRoom.set(roomName, { roomName, sessionId: 'declined-1', notesMarkdown: exampleMarkdown });
  const before = noteRequests.length;
  await sendWebhook(notesCompleted(roomName, 'declined-1'));
  const result = await api('POST', `/api/visits/${visit.id}/ai-draft/fetch`, { token: deskToken });
  assert.equal(result.body.status, 'consent_declined');
  assert.equal(noteRequests.length, before);
});

test('a completed webhook with no transcript records the terminal failure without fetching', async () => {
  const { visitId, roomName } = await visitInConsult();
  const before = noteRequests.length;
  await sendWebhook(notesCompleted(roomName, 'empty-2', { status: 'skipped_empty', notesAvailable: false, transcriptCount: 0 }));
  const draft = (await api('GET', `/api/visits/${visitId}/ai-draft`, { token: deskToken })).body;
  assert.equal(draft.status, 'no_transcript');
  assert.equal(noteRequests.length, before);
});
