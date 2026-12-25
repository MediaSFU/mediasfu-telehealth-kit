import type { VisitNote } from './types.ts';

/**
 * Validates the AI scribe's visit note (see scribe/visit-note.schema.json). The note is always a draft until
 * a doctor signs it; this module refuses a note that claims to be signed without a signer and time.
 */
type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null;
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const strArray = (v: unknown, maxItems: number, maxLen: number): v is string[] => Array.isArray(v) && v.length <= maxItems && v.every((s) => str(s, maxLen));

/** What is wrong with a note, in plain words. An empty list means that it is a `VisitNote`. */
export function validateVisitNote(note: unknown): string[] {
  const errors: string[] = [];
  if (!isObject(note) || Array.isArray(note)) return ['The note must be a JSON object.'];

  if (note.schema !== 'mediasfu.telehealth.visit-note/v1') errors.push('schema must be "mediasfu.telehealth.visit-note/v1".');
  if (!str(note.language || '', 24)) errors.push('language must be a short language code.');

  const s = note.summary;
  if (!isObject(s)) {
    errors.push('summary is required.');
  } else {
    for (const key of ['chiefComplaint', 'history', 'examination', 'assessment', 'plan']) {
      if (!str(s[key] ?? '', 4000)) errors.push(`summary.${key} must be text up to 4000 characters.`);
    }
    if (!strArray(s.redFlags ?? [], 20, 300)) errors.push('summary.redFlags must be a list of short strings.');
    if (!strArray(s.followUp ?? [], 20, 300)) errors.push('summary.followUp must be a list of short strings.');
  }

  const p = note.prescriptionDraft;
  if (!isObject(p)) {
    errors.push('prescriptionDraft is required.');
  } else {
    if (!Array.isArray(p.items) || p.items.length > 20) {
      errors.push('prescriptionDraft.items must be a list of up to 20 items.');
    } else {
      p.items.forEach((entry: unknown, i) => {
        const item = isObject(entry) ? entry : null;
        if (!item || !str(item.medicine, 200) || !item.medicine.trim()) errors.push(`prescriptionDraft.items[${i}].medicine is required.`);
        for (const key of ['strength', 'dose', 'frequency', 'duration', 'route', 'instructions']) {
          if (!str(item?.[key] ?? '', 300)) errors.push(`prescriptionDraft.items[${i}].${key} must be short text.`);
        }
      });
    }
    if (!strArray(p.advice ?? [], 20, 300)) errors.push('prescriptionDraft.advice must be a list of short strings.');
    if (!strArray(p.investigations ?? [], 20, 300)) errors.push('prescriptionDraft.investigations must be a list of short strings.');
  }

  const r = note.review;
  if (!isObject(r) || (r.status !== 'draft' && r.status !== 'signed')) {
    errors.push('review.status must be "draft" or "signed".');
  } else if (r.status === 'signed' && (!str(r.signedBy, 200) || !r.signedBy || !str(r.signedAt, 40) || !r.signedAt)) {
    errors.push('A signed note needs review.signedBy and review.signedAt.');
  }
  return errors;
}

/**
 * Pulls the visit-note JSON out of the AI note taker's output (a Markdown note followed by a fenced ```json block),
 * or accepts bare JSON. The last json block wins, in case the model quotes an example earlier in the note.
 * Returns { note, errors }: note is a draft (review.status forced to "draft") only when errors is empty.
 */
export function extractVisitNote(text: unknown): { note: VisitNote | null; errors: string[] } {
  if (typeof text !== 'string' || !text.trim()) return { note: null, errors: ['The AI note is empty.'] };
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  const candidate = blocks.at(-1)?.[1] ?? text;
  let parsed: unknown;
  try { parsed = JSON.parse(candidate); } catch { return { note: null, errors: ['The AI note has no valid JSON block.'] }; }
  const note: unknown = isObject(parsed) && !Array.isArray(parsed) ? { ...parsed, review: { status: 'draft' } } : parsed;
  const errors = validateVisitNote(note);
  return errors.length ? { note: null, errors } : { note: note as VisitNote, errors: [] };
}

/** An empty draft, for doctors who write the note themselves or when the AI scribe is off. */
export function emptyVisitNote(language = 'en'): VisitNote {
  return {
    schema: 'mediasfu.telehealth.visit-note/v1',
    language,
    summary: { chiefComplaint: '', history: '', examination: '', assessment: '', plan: '', redFlags: [], followUp: [] },
    prescriptionDraft: { items: [], advice: [], investigations: [] },
    review: { status: 'draft' },
  };
}
