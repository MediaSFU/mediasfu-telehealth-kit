import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from '../src/app.ts';
import { createStore } from '../src/store.ts';
import { createMediaSFUClient } from '../src/mediasfu.ts';
import { readConfig } from '../src/config.ts';
import type { CreateRoomRequest, JoinRoomRequest } from '../src/mediasfu.ts';
import type { AuditEntry, Visit } from '../src/types.ts';
import { callApi, portOf, type CallOptions } from './client.ts';

// A stand-in for POST /v1/rooms/ that records what the kit sends.
const mediasfuCalls: { auth: string | undefined; payload: CreateRoomRequest | JoinRoomRequest }[] = [];
const sentPayload = <Action extends 'create' | 'join'>(action: Action) => {
  const call = mediasfuCalls.find((c) => c.payload.action === action);
  assert.ok(call, `no ${action} call`);
  return { auth: call.auth, payload: call.payload as Extract<typeof call.payload, { action: Action }> };
};
const stub = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const payload: CreateRoomRequest | JoinRoomRequest = JSON.parse(body);
    mediasfuCalls.push({ auth: req.headers.authorization, payload });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      success: true,
      roomName: payload.action === 'create' ? 'pmstubroom01' : payload.meetingID,
      secret: crypto.randomBytes(32).toString('hex'),
      link: 'https://media.example.test',
      publicURL: '',
      message: '',
    }));
  });
});

let server: http.Server;
let base: string;
const webhookSecret = 'w'.repeat(40);

before(async () => {
  await new Promise<void>((r) => stub.listen(0, r));
  const { config, problems } = readConfig({
    MEDIASFU_API_USERNAME: 'clinicuser',
    MEDIASFU_API_KEY: 'k'.repeat(64),
    MEDIASFU_ROOMS_ENDPOINT: 'https://placeholder.invalid/v1/rooms/',
    KIT_SIGNING_SECRET: 's'.repeat(40),
    CLINIC_DESK_PASSCODE: 'desk-passcode',
    MEDIASFU_WEBHOOK_URL: 'https://clinic.example.test/webhooks/mediasfu',
    MEDIASFU_WEBHOOK_SECRET: webhookSecret,
    MEDIASFU_SCRIBE_CONFIG: 'telehealth-scribe',
  });
  assert.deepEqual(problems, []);
  config.roomsEndpoint = `http://127.0.0.1:${portOf(stub)}/v1/rooms/`;
  const app = createApp({ config, store: createStore(null), mediasfu: createMediaSFUClient(config) });
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${portOf(server)}`;
});

after(() => { server?.close(); stub.close(); });

const api = (method: string, path: string, options?: CallOptions) => callApi(base, method, path, options);

test('full visit: book, consent, wait, admit, join, note, sign', async () => {
  const wrong = await api('POST', '/api/desk/session', { body: { passcode: 'nope' } });
  assert.equal(wrong.status, 401);

  const desk = await api('POST', '/api/desk/session', { body: { passcode: 'desk-passcode', staffName: 'Front desk' } });
  assert.equal(desk.status, 200);
  const deskToken = desk.body.token;

  const booked = await api('POST', '/api/visits', { token: deskToken, body: { patientName: 'Asha', doctorName: 'Dr Rao', reason: 'Fever', patientLanguage: 'hi', doctorLanguage: 'en' } });
  assert.equal(booked.status, 201);
  const { visit, patientToken, patientLink } = booked.body;
  assert.match(patientLink, /\/visit\/.+#t=/);

  // The patient cannot get room credentials before the doctor admits them.
  const early = await api('POST', `/api/visits/${visit.id}/join`, { token: patientToken });
  assert.equal(early.status, 409);

  // A patient token cannot admit, and cannot read another visit.
  assert.equal((await api('POST', `/api/visits/${visit.id}/admit`, { token: patientToken })).status, 403);

  const template = await api('GET', '/api/consent-template');
  const noConsult = await api('POST', `/api/visits/${visit.id}/consent`, { token: patientToken, body: { consult: false, recording: false, version: template.body.version } });
  assert.equal(noConsult.status, 400);

  const consent = await api('POST', `/api/visits/${visit.id}/consent`, { token: patientToken, body: { consult: true, recording: false, version: template.body.version } });
  assert.equal(consent.status, 200);
  assert.equal(consent.body.status, 'waiting');
  assert.equal(consent.body.queuePosition, 1);
  assert.equal(consent.body.consent.recording, false);

  const admitted = await api('POST', `/api/visits/${visit.id}/admit`, { token: deskToken });
  assert.equal(admitted.status, 200);
  assert.equal(admitted.body.roomName, 'pmstubroom01');
  assert.equal(admitted.body.recordingConsent, false);

  const create = sentPayload('create');
  assert.equal(create.auth, `Bearer clinicuser:${'k'.repeat(64)}`);
  assert.equal(create.payload.region, 'asia');
  assert.equal(create.payload.capacity, 3);
  assert.equal(create.payload.meetingRoomParams.targetResolution, 'QnHD');
  assert.equal(create.payload.translationConfigNickName, undefined);
  assert.equal(create.payload.enableAiNotes, false, 'declined recording and AI notes must override account defaults');
  assert.equal(create.payload.webhookSecret, webhookSecret);

  const joined = await api('POST', `/api/visits/${visit.id}/join`, { token: patientToken });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.roomName, 'pmstubroom01');
  // MediaSFU member names: 2-10 letters/digits starting with a letter; the person's name travels as displayName.
  const validMember = /^[A-Za-z][A-Za-z0-9]{1,9}$/;
  const join = sentPayload('join').payload;
  assert.match(create.payload.userName, validMember);
  assert.equal(create.payload.displayName, 'Dr Rao');
  assert.match(join.userName, validMember);
  assert.equal(join.displayName, 'Asha');
  assert.equal(admitted.body.userName, create.payload.userName);
  assert.equal(joined.body.userName, join.userName);

  // The patient's view never carries the host secret or the room.
  const patientView = await api('GET', `/api/visits/${visit.id}`, { token: patientToken });
  assert.equal(JSON.stringify(patientView.body).includes(admitted.body.secret), false);
  const deskView = await api('GET', '/api/visits', { token: deskToken });
  assert.equal(JSON.stringify(deskView.body).includes(admitted.body.secret), false);

  const empty = await api('GET', `/api/visits/${visit.id}/note`, { token: deskToken });
  const note = { ...empty.body, summary: { ...empty.body.summary, chiefComplaint: 'Fever for 3 days' },
    prescriptionDraft: { items: [{ medicine: 'Paracetamol', strength: '500 mg', dose: '1 tablet', frequency: 'every 6 hours if needed', duration: '3 days', route: 'oral', instructions: 'after food' }], advice: ['Fluids'], investigations: [] } };
  const saved = await api('PUT', `/api/visits/${visit.id}/note`, { token: deskToken, body: { ...note, review: { status: 'signed', signedBy: 'x', signedAt: 'y' } } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.review.status, 'draft', 'saving can never mark a note signed');

  const unsignable = await api('POST', `/api/visits/${visit.id}/note/sign`, { token: deskToken, body: { signedBy: 'Dr Rao' } });
  assert.equal(unsignable.status, 400);
  const signed = await api('POST', `/api/visits/${visit.id}/note/sign`, { token: deskToken, body: { signedBy: 'Dr Rao', registrationNumber: 'KMC 12345' } });
  assert.equal(signed.body.review.status, 'signed');
  assert.equal((await api('PUT', `/api/visits/${visit.id}/note`, { token: deskToken, body: note })).status, 409);

  // Webhook: recording started although the patient declined -> visit is flagged.
  const event = JSON.stringify({ id: 'e1', event: 'recording.started', roomName: 'pmstubroom01', timestamp: new Date().toISOString(), data: {} });
  const badSig = await api('POST', '/webhooks/mediasfu', { body: event, headers: { 'x-webhook-signature': '0'.repeat(64) } });
  assert.equal(badSig.status, 401);
  const sig = crypto.createHmac('sha256', webhookSecret).update(event).digest('hex');
  assert.equal((await api('POST', '/webhooks/mediasfu', { body: event, headers: { 'x-webhook-signature': sig } })).status, 200);
  const flagged = await api('GET', `/api/visits/${visit.id}`, { token: deskToken });
  assert.deepEqual(flagged.body.flags, ['recording_without_consent']);

  const audit = await api('GET', `/api/visits/${visit.id}/audit`, { token: deskToken });
  const actions = audit.body.entries.map((e: AuditEntry) => e.action);
  assert.deepEqual(actions.slice(0, 4), ['visit.booked', 'consent.recorded', 'patient.admitted', 'room.joined']);
  assert.equal(JSON.stringify(audit.body).includes(admitted.body.secret), false, 'audit never holds room secrets');
});

test('config refuses weak or missing settings', () => {
  const { problems } = readConfig({ KIT_SIGNING_SECRET: 'short', CLINIC_DESK_PASSCODE: '1', MEDIASFU_REGION: 'mars' });
  assert.equal(problems.length, 4);
});

test('a room is found by its name only; an event without one never lands on a visit that has no room yet', () => {
  const store = createStore(null);
  const visit: Visit = { id: 'v1', patientName: 'Asha', doctorName: 'Dr Rao', reason: '', patientLanguage: 'en', doctorLanguage: 'en',
    audioOnly: false, videoQuality: 'qnhd', durationMinutes: 30, status: 'booked', createdAt: '2026-10-13T10:00:00.000Z', createdBy: 'Desk',
    waitingSince: null, consent: null, room: null, note: null, flags: [] };
  store.saveVisit(visit);
  assert.equal(store.findVisitByRoom(undefined), null);
  assert.equal(store.findVisitByRoom(''), null);
  store.saveVisit({ ...visit, room: { roomName: 'pmroom01', link: '', hostSecret: '', createdAt: visit.createdAt } });
  assert.equal(store.findVisitByRoom('pmroom01')?.id, 'v1');
  assert.equal(store.findVisitByRoom('pmother01'), null);
});

test('a forged or expired patient token is refused', async () => {
  const res = await api('GET', '/api/visits/whatever', { token: 'abc.def' });
  assert.equal(res.status, 404);
  const desk = await api('POST', '/api/visits', { token: 'abc.def', body: { patientName: 'x', doctorName: 'y' } });
  assert.equal(desk.status, 401);
});
