import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, messageOf } from '../api.ts';
import type { DeskVisit, DraftState, PrescriptionItem, VisitNote } from '../types.ts';
import Icon from '../ui/Icon.tsx';
import { extractVisitNote } from '../../../server/src/scribe.ts';

type Summary = VisitNote['summary'];
type Prescription = VisitNote['prescriptionDraft'];

const SUMMARY_FIELDS: [key: Exclude<keyof Summary, 'redFlags' | 'followUp'>, label: string][] = [
  ['chiefComplaint', 'Chief complaint'],
  ['history', 'History'],
  ['examination', 'Examination (observed on video or reported)'],
  ['assessment', 'Assessment'],
  ['plan', 'Plan'],
];
const ITEM_FIELDS = ['strength', 'dose', 'frequency', 'duration', 'route', 'instructions'] as const;
const lines = (list?: string[]) => (list || []).join('\n');
const toList = (value: string) => value.split('\n').map((s) => s.trim()).filter(Boolean);

/** Pulls the JSON block out of the AI note taker's output (Markdown note + fenced json), or accepts bare JSON. */
export function extractNoteJson(textValue: string): VisitNote {
  const { note, errors } = extractVisitNote(textValue);
  if (!note) throw new Error(errors.join(' '));
  return note;
}

const DRAFT_MESSAGES: Partial<Record<DraftState['status'], string>> = {
  not_ready: 'No AI note for this room yet. It is made when the consult ends.',
  no_transcript: 'MediaSFU finished without a transcript. No AI draft was created. Write the note yourself or check the scribe configuration before another consult.',
  generation_failed: 'MediaSFU could not generate the AI note. Write the note yourself or check the AI provider configuration.',
  consent_declined: 'The patient declined recording and AI-drafted notes. You can write the note yourself.',
  loaded: 'AI draft loaded from MediaSFU. Check every field before you sign.',
  ready: 'An AI draft arrived after you started writing. Your draft is unchanged.',
  invalid: 'The AI note arrived, but its JSON block was missing or invalid, so nothing was filled in.',
  ignored_signed: 'An AI draft arrived after the note was signed. The signed note is unchanged.',
};

export default function NoteEditor({ visit, token }: { visit: DeskVisit; token: string }) {
  const [note, setNote] = useState<VisitNote | null>(null);
  const [paste, setPaste] = useState('');
  const [signer, setSigner] = useState({ signedBy: visit.doctorName, registrationNumber: '' });
  const [message, setMessage] = useState('');
  const [aiDraft, setAiDraft] = useState<DraftState>({ status: 'none' });
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const edited = useRef(false);

  useEffect(() => {
    let stopped = false;
    edited.current = false;
    setNote(null);
    setAiDraft({ status: 'none' });
    api<VisitNote>('GET', `/api/visits/${visit.id}/note`, { token })
      .then((next) => { if (!stopped) setNote(next); })
      .catch((e) => { if (!stopped) setMessage(messageOf(e)); });
    return () => { stopped = true; };
  }, [visit.id, token]);

  const receiveDraft = useCallback(async (next: DraftState, isCurrent: () => boolean = () => true): Promise<DraftState['status']> => {
    if (next.status !== 'loaded') {
      if (isCurrent()) setAiDraft(next);
      return next.status;
    }
    const arrived = await api<VisitNote>('GET', `/api/visits/${visit.id}/note`, { token });
    if (!isCurrent()) return next.status;
    // Server-side overwrite protection cannot see text the doctor has not saved yet.
    if (edited.current) {
      setAiDraft({ ...next, status: 'ready', note: arrived });
      return 'ready';
    }
    setAiDraft(next);
    setNote((current) => current?.review?.status === 'signed' ? current : arrived);
    return next.status;
  }, [visit.id, token]);

  // MediaSFU sends notes.completed when the room's AI notes are final and the server loads the draft. Until it
  // arrives, check every 20 seconds so the draft appears without a reload.
  const waitingForDraft = ['none', 'not_ready'].includes(aiDraft.status) && note?.review?.status !== 'signed';
  useEffect(() => {
    if (!waitingForDraft) return undefined;
    let stopped = false;
    const check = async () => {
      try {
        const next = await api<DraftState>('GET', `/api/visits/${visit.id}/ai-draft`, { token });
        if (stopped) return;
        await receiveDraft(next, () => !stopped);
      } catch { /* keep the editor usable; the next check retries */ }
    };
    check();
    const timer = setInterval(check, 20000);
    return () => { stopped = true; clearInterval(timer); };
  }, [visit.id, token, waitingForDraft, receiveDraft]);

  if (!note) return <aside className="tk-notes"><div className="tk-notes-body"><p className="tk-muted">{message || 'Loading the note…'}</p></div></aside>;
  const signed = note.review?.status === 'signed';
  const setSummary = <Key extends keyof Summary>(key: Key, value: Summary[Key]) => { edited.current = true; setNote({ ...note, summary: { ...note.summary, [key]: value } }); };
  const setRx = (patch: Partial<Prescription>) => { edited.current = true; setNote({ ...note, prescriptionDraft: { ...note.prescriptionDraft, ...patch } }); };
  const setItem = (i: number, key: keyof PrescriptionItem, value: string) => setRx({ items: note.prescriptionDraft.items.map((it, j) => (j === i ? { ...it, [key]: value } : it)) });

  const importScribe = () => {
    try {
      const parsed = extractNoteJson(paste);
      edited.current = true;
      setNote({ ...parsed, review: { status: 'draft' } });
      setPaste('');
      setMessage('AI draft loaded. Check every field before saving.');
    } catch (error) {
      setMessage(`The draft was not loaded. ${messageOf(error)}`);
    }
  };
  const fetchDraft = async () => {
    setFetching(true);
    try {
      const next = await api<DraftState>('POST', `/api/visits/${visit.id}/ai-draft/fetch`, { token });
      const status = await receiveDraft(next);
      setMessage(DRAFT_MESSAGES[status] || '');
    } catch (e) {
      setMessage(messageOf(e));
    } finally {
      setFetching(false);
    }
  };
  const useArrivedDraft = () => {
    edited.current = true;
    if (!aiDraft.note) return;
    setNote({ ...aiDraft.note, review: { status: 'draft' } });
    setAiDraft({ ...aiDraft, status: 'loaded' });
    setMessage('AI draft loaded in place of your draft. Check every field, then save.');
  };
  const persistDraft = async () => {
    const saved = await api<VisitNote>('PUT', `/api/visits/${visit.id}/note`, { token, body: note });
    setNote(saved);
    return saved;
  };
  const save = async () => {
    setSaving(true);
    try {
      await persistDraft();
      setMessage('Draft saved.');
    } catch (e) {
      setMessage(e instanceof ApiError && e.details ? `${e.message}: ${e.details.join(' ')}` : messageOf(e));
    } finally {
      setSaving(false);
    }
  };
  const sign = async () => {
    setSaving(true);
    try {
      await persistDraft();
      setNote(await api<VisitNote>('POST', `/api/visits/${visit.id}/note/sign`, { token, body: signer }));
      setMessage('Signed. The note can no longer be edited.');
    } catch (e) {
      setMessage(messageOf(e));
    } finally {
      setSaving(false);
    }
  };

  const draftTone = ({ loaded: 'ok', ready: 'info', invalid: 'warn', generation_failed: 'warn', no_transcript: 'warn', consent_declined: 'info', not_ready: 'info', ignored_signed: 'info' } as Partial<Record<DraftState['status'], string>>)[aiDraft.status] || 'info';
  const ITEM_LABELS = { strength: 'Strength', dose: 'Dose', frequency: 'Frequency', duration: 'Duration', route: 'Route', instructions: 'Instructions' };

  return (
    <aside className="tk-notes" aria-label="Visit note">
      <div className="tk-notes-body">
        <div className="tk-notes-head">
          <div className="tk-note-section-head">
            <span className="tk-note-section-icon"><Icon name="file" size={16} /></span>
            <h2>Visit note</h2>
          </div>
          <span className={`tk-chip ${signed ? 'tk-chip-ok' : 'tk-chip-warn'}`}>{signed ? <><Icon name="check" size={12} strokeWidth={2.6} /> Signed</> : 'Draft'}</span>
        </div>

        {!signed && aiDraft.status !== 'none' && (
          <div className={`tk-notice tk-notice-${draftTone}`} role="status">
            <Icon name="sparkles" />
            <div className="tk-notice-body">
              <span>{DRAFT_MESSAGES[aiDraft.status]}</span>
              {aiDraft.status === 'ready' && (
                <div><button type="button" className="tk-btn tk-btn-small" onClick={useArrivedDraft}>Replace my draft with the AI draft</button></div>
              )}
              {aiDraft.status === 'invalid' && aiDraft.markdown && (
                <details className="tk-disclosure"><summary>Read the AI note</summary><pre className="tk-ai-markdown">{aiDraft.markdown}</pre></details>
              )}
            </div>
          </div>
        )}

        {!signed && ['none', 'not_ready'].includes(aiDraft.status) && (
          <div className="tk-note-section">
            <details className="tk-disclosure">
              <summary><Icon name="sparkles" size={16} /> AI scribe draft</summary>
              <div className="tk-disclosure-body">
                <p className="tk-muted">The draft fills in by itself when MediaSFU finishes the AI notes, usually a minute after the consult ends.</p>
                <div><button type="button" className="tk-btn tk-btn-small" disabled={fetching} onClick={fetchDraft}>{fetching ? 'Checking…' : 'Check now'}</button></div>
                <p className="tk-muted">Or paste the AI note for this room from your MediaSFU dashboard:</p>
                <textarea className="tk-input" rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste the AI note here" />
                <div><button type="button" className="tk-btn tk-btn-small" disabled={!paste.trim()} onClick={importScribe}>Load pasted draft</button></div>
              </div>
            </details>
          </div>
        )}

        <fieldset disabled={signed || saving}>
          <div className="tk-note-section">
            <div className="tk-note-section-head"><span className="tk-note-section-icon"><Icon name="stethoscope" size={16} /></span><h3>Clinical summary</h3></div>
            {SUMMARY_FIELDS.map(([key, label]) => (
              <label key={key} className="tk-field">
                <span>{label}</span>
                <textarea className="tk-input" rows={2} value={note.summary[key]} onChange={(e) => setSummary(key, e.target.value)} />
              </label>
            ))}
            <label className="tk-field"><span>Red flags <span className="tk-field-hint">one per line</span></span>
              <textarea className="tk-input" rows={2} value={lines(note.summary.redFlags)} onChange={(e) => setSummary('redFlags', toList(e.target.value))} />
            </label>
            <label className="tk-field"><span>Follow-up <span className="tk-field-hint">one per line</span></span>
              <textarea className="tk-input" rows={2} value={lines(note.summary.followUp)} onChange={(e) => setSummary('followUp', toList(e.target.value))} />
            </label>
          </div>

          <div className="tk-note-section">
            <div className="tk-notes-head">
              <div className="tk-note-section-head"><span className="tk-note-section-icon"><Icon name="pill" size={16} /></span><h3>Prescription draft</h3></div>
              {!signed && <button type="button" className="tk-btn tk-btn-small" onClick={() => setRx({ items: [...note.prescriptionDraft.items, { medicine: '' }] })}><Icon name="plus" size={14} /> Medicine</button>}
            </div>
            {note.prescriptionDraft.items.length === 0 && <p className="tk-muted">No medicines yet. Add one if the doctor prescribes.</p>}
            {note.prescriptionDraft.items.map((item, i) => (
              <div key={i} className="tk-rx">
                <div className="tk-rx-medicine">
                  <input className="tk-input" placeholder="Medicine" aria-label={`Medicine ${i + 1}`} value={item.medicine || ''} onChange={(e) => setItem(i, 'medicine', e.target.value)} />
                  {!signed && (
                    <button type="button" className="tk-btn tk-btn-ghost tk-icon-btn" aria-label={`Remove medicine ${i + 1}`}
                      onClick={() => setRx({ items: note.prescriptionDraft.items.filter((_, j) => j !== i) })}><Icon name="trash" size={16} /></button>
                  )}
                </div>
                {ITEM_FIELDS.map((key) => (
                  <label key={key} className={`tk-rx-label ${key === 'instructions' ? 'tk-rx-wide' : ''}`}>
                    {ITEM_LABELS[key]}
                    <input className="tk-input" aria-label={`${ITEM_LABELS[key]} ${i + 1}`} value={item[key] || ''} onChange={(e) => setItem(i, key, e.target.value)} />
                  </label>
                ))}
              </div>
            ))}
            <label className="tk-field"><span>Advice <span className="tk-field-hint">one per line</span></span>
              <textarea className="tk-input" rows={2} value={lines(note.prescriptionDraft.advice)} onChange={(e) => setRx({ advice: toList(e.target.value) })} />
            </label>
            <label className="tk-field"><span>Investigations <span className="tk-field-hint">one per line</span></span>
              <textarea className="tk-input" rows={2} value={lines(note.prescriptionDraft.investigations)} onChange={(e) => setRx({ investigations: toList(e.target.value) })} />
            </label>
          </div>
        </fieldset>
        {message && <div className="tk-notice" role="status"><Icon name="info" /><span>{message}</span></div>}
      </div>

      {note.review.status === 'signed' ? (
        <div className="tk-sign">
          <div className="tk-notice tk-notice-ok"><Icon name="checkCircle" />
            <span>Signed by <strong>{note.review.signedBy}</strong> ({note.review.registrationNumber}) on {new Date(note.review.signedAt).toLocaleString()}. The note is locked.</span>
          </div>
        </div>
      ) : (
        <div className="tk-sign">
          <div className="tk-sign-row">
            <input className="tk-input" placeholder="Doctor's name" aria-label="Doctor's name" value={signer.signedBy} onChange={(e) => setSigner({ ...signer, signedBy: e.target.value })} />
            <input className="tk-input" placeholder="Registration no." aria-label="Registration number" value={signer.registrationNumber} onChange={(e) => setSigner({ ...signer, registrationNumber: e.target.value })} />
          </div>
          <div className="tk-sign-row">
            <button type="button" className="tk-btn" disabled={saving} onClick={save}><Icon name="save" size={16} /> Save draft</button>
            <button type="button" className="tk-btn tk-btn-primary" disabled={saving || !signer.signedBy || !signer.registrationNumber} onClick={sign}><Icon name="pen" size={16} /> Review done, sign</button>
          </div>
        </div>
      )}
    </aside>
  );
}
