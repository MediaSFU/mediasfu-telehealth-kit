import { signAssist } from './signLanguage.js';
import crypto from 'node:crypto';

/**
 * MediaSFU room member names must be 2-10 letters or digits, starting with a letter. People's names travel separately
 * as `displayName` (up to 80 characters). One name per person per visit, so a rejoin replaces the old connection.
 */
export function roomUserName(personName, role) {
  // The SDK's default room UI shows this name, so keep it readable: "DrRao123" for doctors, "Asha784" for patients.
  const words = String(personName || '').normalize('NFKD').replace(/^\s*dr\.?\s+/i, '').trim().split(/\s+/);
  const clean = (s) => s.replace(/[^A-Za-z0-9]/g, '');
  const digits = crypto.randomInt(100, 1000);
  if (role === 'doctor') return `Dr${clean(words[words.length - 1] || '').slice(0, 5)}${digits}`;
  const first = clean(words[0] || '').slice(0, 7);
  return /^[A-Za-z]/.test(first) ? `${first}${digits}` : `Pt${first.slice(0, 5)}${digits}`;
}

/**
 * Talks to the MediaSFU rooms API (POST /v1/rooms/) with the clinic's API key.
 * Returns only what a client SDK needs to connect: { roomName, secret, link }.
 */
export function createMediaSFUClient(config, fetchImpl = globalThis.fetch) {
  const call = async (payload, { idempotencyKey } = {}) => {
    if (config.mock) {
      const roomName = payload.action === 'create'
        ? `mock${crypto.randomBytes(6).toString('hex')}`
        : payload.meetingID;
      return { roomName, secret: crypto.randomBytes(32).toString('hex'), link: 'https://mock.invalid' };
    }

    const response = await fetchImpl(config.roomsEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiUserName}:${config.apiKey}`,
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const text = await response.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
    if (!response.ok || !body || body.success === false || typeof body.error === 'string') {
      const reason = body?.error || body?.reason || body?.message || `HTTP ${response.status}`;
      const error = new Error(`MediaSFU ${payload.action} failed: ${reason}`);
      error.status = response.status;
      throw error;
    }
    if (!body.roomName || !body.secret || !body.link) throw new Error(`MediaSFU ${payload.action} returned an incomplete response.`);
    return { roomName: body.roomName, secret: body.secret, link: body.link, signAssist: body.signAssist || null };
  };

  return {
    /** Creates the consult room with the doctor as host. */
    createConsultRoom({ id, hostUserName, doctorName, durationMinutes, audioOnly, videoQuality, attachAiConfig, signLanguage, patientUserName }) {
      const signs = signLanguage === true ? config.signLanguage : null;
      // Hands need a sharper picture to be read.
      const resolution = videoQuality === 'sd' || signs === 'asl-both' ? 'sd' : 'QnHD';
      const payload = {
        action: 'create',
        userName: hostUserName,
        displayName: doctorName,
        duration: durationMinutes,
        // Doctor, patient, and one caregiver or interpreter. The signing avatar takes a place of its own.
        capacity: signs ? 4 : 3,
        eventType: 'conference',
        // Explicit false overrides account defaults when recording/AI-note consent was declined.
        enableAiNotes: false,
        meetingRoomParams: {
          type: 'conference',
          // Always a video room. Current SDKs (mediasfu-reactjs 4.4.2, mediasfu_sdk 2.4.1) refuse to turn the
          // microphone on in rooms created with mediaType 'audio'. An audio-only visit is a video room where cameras
          // stay off: a camera that is off sends no video and is not billed as a video stream.
          mediaType: 'video',
          targetResolution: resolution,
          targetResolutionHost: resolution,
        },
        region: config.region,
      };
      // required: false opens the room even when the avatar cannot come; the answer then says why.
      if (signs) payload.signAssist = { ...signAssist(signs, patientUserName), required: false };
      if (attachAiConfig && config.scribeConfig) {
        payload.supportTranslation = true;
        payload.translationConfigNickName = config.scribeConfig;
        // AI notes run only when the room asks for them; the config's aiNoteTakerConfig alone does not turn them on.
        payload.enableAiNotes = true;
      }
      if (config.webhookUrl) {
        payload.webhookUrl = config.webhookUrl;
        payload.webhookSecret = config.webhookSecret;
      }
      // One key per visit: a retry gives the same room, and two visits booked in the same minute never share one.
      return call(payload, { idempotencyKey: id ? `visit-${id}` : undefined });
    },

    joinConsultRoom({ roomName, userName, displayName }) {
      return call({ action: 'join', meetingID: roomName, userName, displayName });
    },

    /**
     * Fetches the room's finished AI note (GET <notes endpoint>?roomName=&sessionId=) with the same API key.
     * Returns { roomName, sessionId, finalizedAt, notesMarkdown } or null when MediaSFU has no note for the room yet.
     * The note text is health data: it is returned to the caller and never logged here.
     */
    async fetchRoomNote({ roomName, sessionId }) {
      if (config.mock) return null;
      const url = new URL(config.notesEndpoint);
      url.searchParams.set('roomName', roomName);
      if (sessionId) url.searchParams.set('sessionId', sessionId);
      const response = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${config.apiUserName}:${config.apiKey}` },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 404) return null;
      let body = null;
      try { body = await response.json(); } catch { body = null; }
      if (!response.ok || !body || body.success !== true || !body.note) {
        const error = new Error(`MediaSFU note fetch failed: ${typeof body?.error === 'string' ? body.error : `HTTP ${response.status}`}`);
        error.status = response.status;
        throw error;
      }
      const { note } = body;
      if (note.roomName !== roomName || (sessionId && note.sessionId !== sessionId)) {
        throw new Error('MediaSFU note identity did not match the requested room and session.');
      }
      return {
        roomName: note.roomName,
        sessionId: note.sessionId || null,
        finalizedAt: note.finalizedAt || null,
        transcriptCount: Number.isSafeInteger(note.transcriptCount) && note.transcriptCount >= 0 ? note.transcriptCount : null,
        notesMarkdown: typeof note.notesMarkdown === 'string' ? note.notesMarkdown : null,
      };
    },
  };
}
