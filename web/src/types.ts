// What the pages get from the kit server. The visit, the note and the consent are the server's own types.
import type { AiDraft, AiDraftStatus, Visit, VisitNote } from '../../server/src/types.ts';

export type { VisitNote };
export type { Consent, PrescriptionItem } from '../../server/src/types.ts';

/** A visit as the clinic desk sees it. */
export interface DeskVisit extends Omit<Visit, 'room' | 'aiDraft'> {
  roomName: string | null;
  queuePosition: number | null;
}
/** A visit as the patient sees it. */
export interface PatientView extends Pick<Visit, 'id' | 'status' | 'doctorName' | 'patientName' | 'audioOnly'> {
  clinicName: string;
  queuePosition: number | null;
}
/** What a page needs to enter the consult room. */
export interface RoomCreds {
  roomName: string;
  secret: string;
  link: string;
  userName: string;
  displayName?: string;
  recordingConsent: boolean;
  audioOnly: boolean;
  signLanguageNotice?: string;
}
export interface Health {
  clinicName?: string;
  signLanguage?: 'asl' | 'bsl' | 'asl-both' | null;
}
interface ConsentPart { title: string; points: string[]; agree: string }
export interface ConsentTemplate {
  version: string;
  consult: ConsentPart;
  recording: ConsentPart & { decline: string };
}
/** The AI draft's state on this page. `none` until the server has said something. */
export interface DraftState extends Partial<Omit<AiDraft, 'status'>> {
  status: AiDraftStatus | 'none';
}
