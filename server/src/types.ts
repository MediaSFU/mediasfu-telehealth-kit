// The kit's data in one place: what a visit is, what the doctor signs, and what MediaSFU sends.

export type VisitStatus = 'booked' | 'waiting' | 'in_consult' | 'completed';

export interface Consent {
  version: string;
  consult: true;
  /** Recording and AI notes. */
  recording: boolean;
  givenBy: string;
  relationship: string;
  /** ISO 8601, like every time in this file. */
  at: string;
  userAgent: string;
}

export interface VisitRoom {
  roomName: string;
  link: string;
  /** Goes to the doctor only. */
  hostSecret: string;
  createdAt: string;
}

/** The short names people carry inside the room. */
export interface RoomUserNames {
  doctor: string;
  patient: string;
}

export interface PrescriptionItem {
  medicine: string;
  strength?: string;
  dose?: string;
  frequency?: string;
  duration?: string;
  route?: string;
  instructions?: string;
}

export type NoteReview =
  | { status: 'draft' }
  | { status: 'signed'; signedBy: string; signedAt: string; registrationNumber?: string };

/** See scribe/visit-note.schema.json. */
export interface VisitNote {
  schema: 'mediasfu.telehealth.visit-note/v1';
  language?: string;
  summary: {
    chiefComplaint?: string;
    history?: string;
    examination?: string;
    assessment?: string;
    plan?: string;
    redFlags?: string[];
    followUp?: string[];
  };
  prescriptionDraft: { items: PrescriptionItem[]; advice?: string[]; investigations?: string[] };
  review: NoteReview;
}

export type AiDraftStatus =
  | 'loaded' // became the visit's note
  | 'ready' // waits for the doctor, who has already written a note
  | 'invalid' // readable text, but no valid note in it
  | 'not_ready'
  | 'no_transcript'
  | 'generation_failed'
  | 'consent_declined'
  | 'ignored_signed';

export interface AiDraft {
  status: AiDraftStatus;
  sessionId: string | null;
  receivedAt: string;
  finalizedAt?: string | null;
  note?: VisitNote;
  markdown?: string;
  errors?: string[];
}

export interface Visit {
  id: string;
  patientName: string;
  doctorName: string;
  reason: string;
  patientLanguage: string;
  doctorLanguage: string;
  audioOnly: boolean;
  videoQuality: 'sd' | 'qnhd';
  signLanguage?: boolean;
  /** Why the signing avatar isn't in the room. Empty when all is well. */
  signLanguageNotice?: string;
  durationMinutes: number;
  status: VisitStatus;
  createdAt: string;
  createdBy: string;
  waitingSince: string | null;
  admittedAt?: string;
  completedAt?: string;
  consent: Consent | null;
  room: VisitRoom | null;
  roomUserNames?: RoomUserNames;
  recording?: { lastEvent: string; at: string };
  note: VisitNote | null;
  aiDraft?: AiDraft;
  flags: string[];
}

/** One line of the audit trail. Never holds room secrets or note text. */
export interface AuditEntry {
  at: string;
  visitId: string;
  actor: string;
  action: string;
  [detail: string]: string | number | boolean | null | undefined;
}

/** What MediaSFU posts to /webhooks/mediasfu, signed with your webhook secret. */
export interface RoomEvent {
  event: string;
  id?: string;
  roomName?: string;
  timestamp?: string;
  /** For notes.completed. It carries no note text, only what is needed to fetch the note. */
  data?: {
    sessionId?: unknown;
    status?: unknown;
    notesAvailable?: unknown;
    transcriptCount?: unknown;
    targetLanguage?: unknown;
    finalizedAt?: unknown;
    fetch?: { method: string; path: string };
  };
}
