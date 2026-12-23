import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { signToken, verifyToken, verifyWebhookSignature, constantTimeEquals } from './tokens.js';
import { validateVisitNote, emptyVisitNote, extractVisitNote } from './scribe.js';
import { roomUserName } from './mediasfu.js';
import { signLanguageProblem } from './signLanguage.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const consentTemplate = JSON.parse(fs.readFileSync(path.join(here, '..', 'consent', 'consent-v1.json'), 'utf8'));

const DESK_TTL = 12 * 60 * 60;
const PATIENT_TTL = 48 * 60 * 60;
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Visit lifecycle: booked -> waiting (patient consented and checked in) -> in_consult (doctor admitted) -> completed.
 * The patient never receives room credentials before the doctor admits them, so the queue is enforced here,
 * not in the browser.
 */
export function createApp({ config, store, mediasfu, now = () => new Date() }) {
  const app = express();
  app.disable('x-powered-by');

  // Webhook work that runs after the 200 reply (the AI note fetch). Tests await app.locals.idle().
  const pending = new Set();
  const inBackground = (promise) => {
    pending.add(promise);
    promise.finally(() => pending.delete(promise));
  };
  app.locals.idle = () => Promise.allSettled([...pending]);

  /**
   * Loads the room's AI scribe note from MediaSFU into the visit as a draft. Never overwrites a note the doctor has
   * saved or signed: in that case the AI draft waits in visit.aiDraft for the doctor to load it. The audit trail
   * records what happened, never the note text.
   */
  const importAiDraft = async (visitId, { sessionId = null, actor }) => {
    let visit = store.getVisit(visitId);
    if (!visit?.room?.roomName) return { status: 'no_room' };
    if (visit.consent?.recording !== true) {
      visit.aiDraft = { status: 'consent_declined', sessionId, receivedAt: now().toISOString() };
      store.saveVisit(visit);
      return { status: 'consent_declined' };
    }
    let fetched;
    try {
      fetched = await mediasfu.fetchRoomNote({ roomName: visit.room.roomName, sessionId });
    } catch (error) {
      // Upstream errors may contain private note content or credentials; audit only a bounded category.
      store.audit({ visitId, actor, action: 'ai_draft.fetch_failed', sessionId });
      return { status: 'fetch_failed' };
    }
    visit = store.getVisit(visitId); // the doctor may have saved while we were fetching
    const receivedAt = now().toISOString();
    const base = { sessionId: fetched?.sessionId || sessionId, finalizedAt: fetched?.finalizedAt || null, receivedAt };
    if (fetched?.transcriptCount === 0) {
      visit.aiDraft = { ...base, status: 'no_transcript' };
    } else if (!fetched?.notesMarkdown) {
      visit.aiDraft = { ...base, status: 'not_ready' };
    } else {
      const { note, errors } = extractVisitNote(fetched.notesMarkdown);
      if (!note) {
        // Keep the Markdown so the doctor can still read it and type the note; the JSON block was missing or invalid.
        visit.aiDraft = { ...base, status: 'invalid', errors: errors.slice(0, 10), markdown: fetched.notesMarkdown };
      } else if (visit.note?.review?.status === 'signed') {
        visit.aiDraft = { ...base, status: 'ignored_signed' };
      } else if (visit.note) {
        visit.aiDraft = { ...base, status: 'ready', note, markdown: fetched.notesMarkdown };
      } else {
        visit.note = note;
        visit.aiDraft = { ...base, status: 'loaded', markdown: fetched.notesMarkdown };
      }
    }
    store.saveVisit(visit);
    store.audit({ visitId, actor, action: `ai_draft.${visit.aiDraft.status}`, sessionId: visit.aiDraft.sessionId });
    return { status: visit.aiDraft.status };
  };

  // Webhooks need the raw body for signature checks, so this route is registered before express.json().
  app.post('/webhooks/mediasfu', express.raw({ type: '*/*', limit: '256kb' }), (req, res) => {
    if (!verifyWebhookSignature(config.webhookSecret, req.body, req.get('x-webhook-signature'))) {
      return res.status(401).json({ error: 'Bad signature' });
    }
    let event;
    try { event = JSON.parse(req.body.toString('utf8')); } catch { return res.status(400).json({ error: 'Bad JSON' }); }
    const visit = store.findVisitByRoom(event.roomName);
    if (visit && event.event === 'notes.completed') {
      // The event carries no note text, only a reference; the note is fetched with the API key. Retries of the same
      // event (same id) and repeats for a session already handled are acknowledged without fetching again.
      const sessionId = typeof event.data?.sessionId === 'string' ? event.data.sessionId.slice(0, 120) : null;
      const handled = Boolean(visit.aiDraft) && visit.aiDraft.sessionId === sessionId && visit.aiDraft.status !== 'not_ready';
      store.audit({ visitId: visit.id, actor: 'mediasfu', action: event.event, eventId: event.id || null, sessionId,
        notesStatus: typeof event.data?.status === 'string' ? event.data.status.slice(0, 40) : null, duplicate: handled || undefined });
      if (!handled && event.data?.notesAvailable === true) {
        inBackground(importAiDraft(visit.id, { sessionId, actor: 'mediasfu' }));
      } else if (!handled && event.data?.notesAvailable === false && !visit.aiDraft?.markdown) {
        visit.aiDraft = { sessionId, receivedAt: now().toISOString(),
          status: event.data?.transcriptCount === 0 ? 'no_transcript' : 'generation_failed' };
        store.saveVisit(visit);
      }
      return res.json({ ok: true });
    }
    if (visit) {
      const entry = { visitId: visit.id, actor: 'mediasfu', action: event.event, eventId: event.id || null };
      if (event.event === 'recording.started' && visit.consent?.recording !== true) {
        // Recording is started from inside the room. If it ever starts without consent, make it loud.
        visit.flags = [...new Set([...(visit.flags || []), 'recording_without_consent'])];
        store.saveVisit(visit);
        entry.alert = 'recording started without patient recording consent';
      }
      if (event.event?.startsWith('recording.')) {
        visit.recording = { lastEvent: event.event, at: event.timestamp || now().toISOString() };
        store.saveVisit(visit);
      }
      store.audit(entry);
    }
    res.json({ ok: true });
  });

  app.use(express.json({ limit: '64kb' }));

  const origins = new Set([config.publicAppUrl, ...(config.extraOrigins || [])]);
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && origins.has(origin)) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.set('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const bearer = (req) => verifyToken(config.signingSecret, (req.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  const requireDesk = (req, res, next) => {
    const claims = bearer(req);
    if (claims?.role !== 'desk') return res.status(401).json({ error: 'Clinic desk sign-in required' });
    req.claims = claims;
    next();
  };
  const loadVisit = (req, res, next) => {
    const visit = store.getVisit(req.params.id);
    if (!visit) return res.status(404).json({ error: 'Visit not found' });
    const claims = bearer(req);
    const isDesk = claims?.role === 'desk';
    const isPatient = claims?.role === 'patient' && claims.visitId === visit.id;
    if (!isDesk && !isPatient) return res.status(401).json({ error: 'Not allowed for this visit' });
    req.visit = visit;
    req.claims = claims;
    next();
  };
  const patientOnly = (req, res, next) => (req.claims.role === 'patient' ? next() : res.status(403).json({ error: 'Patient link required' }));
  const deskOnly = (req, res, next) => (req.claims.role === 'desk' ? next() : res.status(403).json({ error: 'Clinic desk sign-in required' }));

  const queuePosition = (visit) => {
    if (visit.status !== 'waiting') return null;
    return store.listVisits()
      .filter((v) => v.status === 'waiting' && v.doctorName === visit.doctorName && v.waitingSince <= visit.waitingSince)
      .length;
  };

  // What a patient may see about their own visit. No secrets, no notes, no other patients.
  const patientView = (visit) => ({
    id: visit.id,
    clinicName: config.clinicName,
    doctorName: visit.doctorName,
    patientName: visit.patientName,
    status: visit.status,
    audioOnly: visit.audioOnly,
    consent: visit.consent ? { consult: visit.consent.consult, recording: visit.consent.recording } : null,
    queuePosition: queuePosition(visit),
  });
  const deskView = (visit) => {
    const { room, aiDraft, ...rest } = visit;
    // List views carry the AI draft's status only; its text comes from GET /api/visits/:id/ai-draft.
    const aiDraftStatus = aiDraft ? { status: aiDraft.status, sessionId: aiDraft.sessionId, receivedAt: aiDraft.receivedAt } : null;
    return { ...rest, aiDraft: aiDraftStatus, roomName: room?.roomName || null, queuePosition: queuePosition(visit) };
  };

  app.get('/api/health', (_req, res) => res.json({ ok: true, mock: config.mock, region: config.region, clinicName: config.clinicName, signLanguage: config.signLanguage || null }));

  app.get('/api/consent-template', (_req, res) => res.json(consentTemplate));

  // --- Clinic desk -------------------------------------------------------------------------------------------
  const attempts = new Map();
  app.post('/api/desk/session', (req, res) => {
    const key = req.ip;
    const record = attempts.get(key) || { count: 0, since: Date.now() };
    if (Date.now() - record.since > 15 * 60 * 1000) Object.assign(record, { count: 0, since: Date.now() });
    if (record.count >= 10) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
    if (!constantTimeEquals(text(req.body?.passcode, 200), config.deskPasscode)) {
      record.count += 1;
      attempts.set(key, record);
      return res.status(401).json({ error: 'Wrong passcode' });
    }
    attempts.delete(key);
    const staffName = text(req.body?.staffName, 80) || 'Clinic desk';
    res.json({ token: signToken(config.signingSecret, { role: 'desk', staffName }, DESK_TTL), staffName });
  });

  app.post('/api/visits', requireDesk, (req, res) => {
    const patientName = text(req.body?.patientName, 80);
    const doctorName = text(req.body?.doctorName, 80);
    if (!patientName || !doctorName) return res.status(400).json({ error: 'Patient and doctor names are required' });
    const visit = {
      id: crypto.randomBytes(9).toString('base64url'),
      patientName,
      doctorName,
      reason: text(req.body?.reason, 500),
      patientLanguage: text(req.body?.patientLanguage, 24) || 'en',
      doctorLanguage: text(req.body?.doctorLanguage, 24) || 'en',
      audioOnly: req.body?.audioOnly === true,
      videoQuality: req.body?.videoQuality === 'sd' ? 'sd' : 'qnhd',
      signLanguage: Boolean(config.signLanguage) && req.body?.signLanguage === true,
      durationMinutes: Math.min(Math.max(Number(req.body?.durationMinutes) || 30, 10), 120),
      status: 'booked',
      createdAt: now().toISOString(),
      createdBy: req.claims.staffName,
      consent: null,
      waitingSince: null,
      room: null,
      note: null,
      flags: [],
    };
    store.saveVisit(visit);
    store.audit({ visitId: visit.id, actor: req.claims.staffName, action: 'visit.booked' });
    const token = signToken(config.signingSecret, { role: 'patient', visitId: visit.id }, PATIENT_TTL);
    // The token rides in the URL fragment, so it is never sent to a web server or written to access logs.
    res.status(201).json({ visit: deskView(visit), patientLink: `${config.publicAppUrl}/visit/${visit.id}#t=${token}`, patientToken: token });
  });

  app.get('/api/visits', requireDesk, (_req, res) => {
    res.json({ visits: store.listVisits().filter((v) => v.status !== 'completed').map(deskView) });
  });

  app.get('/api/visits/:id', loadVisit, (req, res) => {
    res.json(req.claims.role === 'desk' ? deskView(req.visit) : patientView(req.visit));
  });

  // --- Patient -----------------------------------------------------------------------------------------------
  app.post('/api/visits/:id/consent', loadVisit, patientOnly, (req, res) => {
    const visit = req.visit;
    if (!['booked', 'waiting'].includes(visit.status)) return res.status(409).json({ error: 'This visit is no longer open' });
    if (req.body?.consult !== true) return res.status(400).json({ error: 'Consent to the video consultation is required to continue' });
    if (typeof req.body?.recording !== 'boolean') return res.status(400).json({ error: 'Choose whether the visit may be recorded' });
    if (req.body?.version !== consentTemplate.version) return res.status(409).json({ error: 'The consent text has changed. Reload and read it again.' });
    visit.consent = {
      version: consentTemplate.version,
      consult: true,
      recording: req.body.recording,
      givenBy: text(req.body?.givenBy, 80) || visit.patientName,
      relationship: text(req.body?.relationship, 40) || 'self',
      at: now().toISOString(),
      userAgent: text(req.get('user-agent'), 200),
    };
    visit.status = 'waiting';
    visit.waitingSince = visit.waitingSince || now().toISOString();
    store.saveVisit(visit);
    store.audit({ visitId: visit.id, actor: 'patient', action: 'consent.recorded', recording: visit.consent.recording, version: visit.consent.version });
    res.json(patientView(visit));
  });

  // Visits saved before room user names were stored have none; give them names once instead of failing the join.
  const ensureRoomUserNames = (visit) => {
    if (visit.roomUserNames?.doctor && visit.roomUserNames?.patient) return visit.roomUserNames;
    visit.roomUserNames = {
      doctor: visit.roomUserNames?.doctor || roomUserName(visit.doctorName, 'doctor'),
      patient: visit.roomUserNames?.patient || roomUserName(visit.patientName, 'patient'),
    };
    store.saveVisit(visit);
    return visit.roomUserNames;
  };

  app.post('/api/visits/:id/join', loadVisit, patientOnly, async (req, res) => {
    const visit = req.visit;
    if (visit.status !== 'in_consult' || !visit.room) return res.status(409).json({ error: 'The doctor has not admitted you yet', status: visit.status });
    try {
      const userName = ensureRoomUserNames(visit).patient;
      const creds = await mediasfu.joinConsultRoom({ roomName: visit.room.roomName, userName, displayName: visit.patientName });
      store.audit({ visitId: visit.id, actor: 'patient', action: 'room.joined' });
      res.json({ ...creds, userName, displayName: visit.patientName, recordingConsent: visit.consent?.recording === true, audioOnly: visit.audioOnly === true });
    } catch (error) {
      store.audit({ visitId: visit.id, actor: 'patient', action: 'room.join_failed', reason: error.message });
      res.status(502).json({ error: 'Could not reach the consult room. Try again in a moment.' });
    }
  });

  // --- Doctor ------------------------------------------------------------------------------------------------
  app.post('/api/visits/:id/admit', loadVisit, deskOnly, async (req, res) => {
    const visit = req.visit;
    if (!['waiting', 'in_consult'].includes(visit.status)) return res.status(409).json({ error: 'The patient is not in the waiting room' });
    try {
      if (!visit.room) {
        delete visit.roomUserNames;
        ensureRoomUserNames(visit);
        // One MediaSFU translation config carries both live translation and the AI note taker (the scribe).
        const created = await mediasfu.createConsultRoom({
          ...visit,
          hostUserName: visit.roomUserNames.doctor,
          patientUserName: visit.roomUserNames.patient,
          attachAiConfig: Boolean(config.scribeConfig) && visit.consent?.recording === true,
        });
        visit.room = { roomName: created.roomName, link: created.link, hostSecret: created.secret, createdAt: now().toISOString() };
        visit.signLanguageNotice = visit.signLanguage && created.signAssist?.state === 'refused'
          ? signLanguageProblem(created.signAssist.reason) || 'The signing avatar could not join this visit.'
          : '';
        visit.status = 'in_consult';
        visit.admittedAt = now().toISOString();
        store.saveVisit(visit);
        store.audit({ visitId: visit.id, actor: req.claims.staffName, action: 'patient.admitted' });
      }
      res.json({
        roomName: visit.room.roomName,
        secret: visit.room.hostSecret,
        link: visit.room.link,
        userName: ensureRoomUserNames(visit).doctor,
        displayName: visit.doctorName,
        recordingConsent: visit.consent?.recording === true,
        audioOnly: visit.audioOnly === true,
        signLanguageNotice: visit.signLanguageNotice || '',
      });
    } catch (error) {
      store.audit({ visitId: visit.id, actor: req.claims.staffName, action: 'room.create_failed', reason: error.message });
      res.status(502).json({ error: 'Could not open the consult room. Check the MediaSFU settings and try again.' });
    }
  });

  app.post('/api/visits/:id/complete', loadVisit, deskOnly, (req, res) => {
    req.visit.status = 'completed';
    req.visit.completedAt = now().toISOString();
    store.saveVisit(req.visit);
    store.audit({ visitId: req.visit.id, actor: req.claims.staffName, action: 'visit.completed' });
    res.json(deskView(req.visit));
  });

  app.get('/api/visits/:id/note', loadVisit, deskOnly, (req, res) => {
    res.json(req.visit.note || emptyVisitNote(req.visit.doctorLanguage));
  });

  app.put('/api/visits/:id/note', loadVisit, deskOnly, (req, res) => {
    if (req.visit.note?.review?.status === 'signed') return res.status(409).json({ error: 'A signed note cannot be edited' });
    const note = { ...req.body, review: { status: 'draft' } };
    const errors = validateVisitNote(note);
    if (errors.length) return res.status(400).json({ error: 'The note is not valid', details: errors });
    req.visit.note = note;
    store.saveVisit(req.visit);
    store.audit({ visitId: req.visit.id, actor: req.claims.staffName, action: 'note.saved' });
    res.json(note);
  });

  app.post('/api/visits/:id/note/sign', loadVisit, deskOnly, (req, res) => {
    const note = req.visit.note;
    if (!note) return res.status(409).json({ error: 'Save the note before signing it' });
    const signedBy = text(req.body?.signedBy, 200);
    const registration = text(req.body?.registrationNumber, 60);
    if (!signedBy || !registration) return res.status(400).json({ error: 'Doctor name and registration number are required to sign' });
    note.review = { status: 'signed', signedBy, registrationNumber: registration, signedAt: now().toISOString() };
    store.saveVisit(req.visit);
    store.audit({ visitId: req.visit.id, actor: req.claims.staffName, action: 'note.signed', signedBy });
    res.json(note);
  });

  // The AI scribe draft MediaSFU delivered for this visit (status, the draft note, the full Markdown).
  app.get('/api/visits/:id/ai-draft', loadVisit, deskOnly, (req, res) => res.json(req.visit.aiDraft || { status: 'none' }));

  // Fallback when no webhook reaches this server: fetch the room's latest AI note from MediaSFU now.
  app.post('/api/visits/:id/ai-draft/fetch', loadVisit, deskOnly, async (req, res) => {
    if (!req.visit.room) return res.status(409).json({ error: 'This visit has no consult room yet' });
    const { status } = await importAiDraft(req.visit.id, { actor: req.claims.staffName });
    if (status === 'fetch_failed') return res.status(502).json({ error: 'Could not reach MediaSFU. Try again, or paste the note.' });
    res.json(store.getVisit(req.visit.id).aiDraft);
  });

  app.get('/api/visits/:id/audit', loadVisit, deskOnly, (req, res) => res.json({ entries: store.auditFor(req.visit.id) }));

  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Bad JSON' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}
