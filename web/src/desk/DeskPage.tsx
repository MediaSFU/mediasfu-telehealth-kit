import { useCallback, useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import { api, ApiError, messageOf } from '../api.ts';
import LazyConsultRoom from '../room/LazyConsultRoom.tsx';
import NoteEditor from './NoteEditor.tsx';
import type { Consent, DeskVisit, Health, RoomCreds } from '../types.ts';
import Shell, { Logo } from '../ui/Shell.tsx';
import Icon, { Avatar } from '../ui/Icon.tsx';
import { clock, since, useNow } from '../ui/time.ts';

const readToken = () => { try { return sessionStorage.getItem('tk-desk'); } catch { return null; } };
const readLocal = (key: string, fallback = '') => { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } };
const writeLocal = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } };

// The desk token's payload carries the staff name; reading it here is for display only (the server verifies the token).
const staffFromToken = (token: string): string => {
  try { return (JSON.parse(atob((token.split('.')[0] ?? '').replace(/-/g, '+').replace(/_/g, '/'))) as { staffName?: string }).staffName || ''; } catch { return ''; }
};

const LANGUAGES: [code: string, name: string][] = [
  ['en', 'English'], ['hi', 'Hindi'], ['bn', 'Bengali'], ['ta', 'Tamil'], ['te', 'Telugu'], ['mr', 'Marathi'], ['kn', 'Kannada'],
  ['ml', 'Malayalam'], ['gu', 'Gujarati'], ['ur', 'Urdu'], ['ar', 'Arabic'], ['es', 'Spanish'], ['fr', 'French'], ['pt', 'Portuguese'],
  ['sw', 'Swahili'], ['yo', 'Yoruba'], ['tw', 'Twi'], ['de', 'German'],
];
const CONNECTION = [
  { id: 'qnhd', label: 'Low-data video', hint: '320×180, best for mobile data', audioOnly: false, videoQuality: 'qnhd' },
  { id: 'sd', label: 'Standard video', hint: '640×360, for good Wi-Fi', audioOnly: false, videoQuality: 'sd' },
  { id: 'audio', label: 'Audio only', hint: 'For very weak connections', audioOnly: true, videoQuality: 'qnhd' },
];

function useClinicName() {
  const [name, setName] = useState('');
  useEffect(() => { api<Health>('GET', '/api/health').then((h) => setName(h.clinicName || '')).catch(() => {}); }, []);
  return name;
}

function SignIn({ clinicName, onSignedIn }: { clinicName: string; onSignedIn: (token: string) => void }) {
  const [passcode, setPasscode] = useState('');
  const [staffName, setStaffName] = useState(() => readLocal('tk-staff'));
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { token } = await api<{ token: string }>('POST', '/api/desk/session', { body: { passcode, staffName } });
      try { sessionStorage.setItem('tk-desk', token); } catch { /* private mode */ }
      writeLocal('tk-staff', staffName);
      onSignedIn(token);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  };
  return (
    <main className="tk-auth">
      <section className="tk-auth-brand">
        <Logo name={clinicName || 'Clinic desk'} />
        <div className="tk-auth-copy">
          <h1>Your clinic, one link away from every patient.</h1>
          <p>Book a visit, send the link, and admit patients from the waiting room. Notes are drafted for you to review and sign.</p>
        </div>
        <ul className="tk-auth-points">
          <li><Icon name="phone" /><span>Patients join from a text or WhatsApp link. No app, no account.</span></li>
          <li><Icon name="shield" /><span>Consent is recorded before every visit, including the recording choice.</span></li>
          <li><Icon name="sparkles" /><span>AI-drafted visit notes that you check, edit and sign.</span></li>
        </ul>
      </section>
      <section className="tk-auth-panel">
        <form className="tk-auth-form" onSubmit={submit}>
          <div>
            <p className="tk-eyebrow">Clinic desk</p>
            <h2>Sign in to the desk</h2>
          </div>
          <label className="tk-field">
            <span>Your name</span>
            <input className="tk-input" autoComplete="name" placeholder="e.g. Priya, front desk" value={staffName} onChange={(e) => setStaffName(e.target.value)} />
          </label>
          <label className="tk-field">
            <span>Desk passcode</span>
            <span className="tk-input-wrap">
              <input className="tk-input" type={show ? 'text' : 'password'} autoComplete="current-password" value={passcode} onChange={(e) => setPasscode(e.target.value)} required />
              <button type="button" className="tk-input-action" onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
            </span>
          </label>
          {error && <div className="tk-notice tk-notice-danger" role="alert"><Icon name="alert" /><span>{error}</span></div>}
          <button type="submit" className="tk-btn tk-btn-primary tk-btn-lg tk-btn-block" disabled={busy || !passcode}>
            {busy ? 'Signing in…' : 'Sign in'} {!busy && <Icon name="arrowRight" />}
          </button>
          <p className="tk-foot-note"><Icon name="lock" size={14} /> Signed-in sessions end when you close this tab.</p>
        </form>
      </section>
    </main>
  );
}

interface Booked { link: string; patientName: string }

function ShareLink({ link, patientName }: Booked) {
  const [copied, setCopied] = useState(false);
  const message = `Hello ${patientName}, here is the link for your video visit: ${link}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  };
  return (
    <div className="tk-notice-body">
      <div className="tk-share-link">
        <code>{link}</code>
        <button type="button" className={`tk-btn tk-btn-small ${copied ? '' : 'tk-btn-primary'}`} onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className="tk-share-grid">
        <a className="tk-btn tk-btn-small" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><Icon name="chat" size={15} /> WhatsApp</a>
        <a className="tk-btn tk-btn-small" href={`sms:?&body=${encodeURIComponent(message)}`}><Icon name="phone" size={15} /> SMS</a>
        <a className="tk-btn tk-btn-small" href={`mailto:?subject=${encodeURIComponent('Your video visit')}&body=${encodeURIComponent(message)}`}><Icon name="mail" size={15} /> Email</a>
      </div>
    </div>
  );
}

function NewVisitDrawer({ token, onClose, onBooked }: { token: string; onClose: () => void; onBooked: () => void }) {
  const blank = () => ({ patientName: '', doctorName: readLocal('tk-doctor'), reason: '', patientLanguage: 'en', doctorLanguage: 'en', connection: 'qnhd', signLanguage: false });
  const [form, setForm] = useState(blank);
  const [signs, setSigns] = useState<Health['signLanguage']>(null); // what the server offers: asl, bsl, asl-both or nothing
  const [booked, setBooked] = useState<Booked | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof typeof form) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [key]: e.target.value });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    api<Health>('GET', '/api/health').then((health) => setSigns(health.signLanguage || null)).catch(() => {});
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { audioOnly, videoQuality } = CONNECTION.find((c) => c.id === form.connection) ?? CONNECTION[0]!;
    try {
      const res = await api<{ patientLink: string }>('POST', '/api/visits', {
        token,
        body: { patientName: form.patientName, doctorName: form.doctorName, reason: form.reason, patientLanguage: form.patientLanguage,
          doctorLanguage: form.doctorLanguage, audioOnly, videoQuality, signLanguage: form.signLanguage },
      });
      writeLocal('tk-doctor', form.doctorName);
      setBooked({ link: res.patientLink, patientName: form.patientName });
      onBooked();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="tk-drawer-backdrop" onClick={onClose} />
      <aside className="tk-drawer" role="dialog" aria-modal="true" aria-labelledby="tk-new-visit">
        <div className="tk-drawer-head">
          <div>
            <p className="tk-eyebrow">New visit</p>
            <h2 id="tk-new-visit">{booked ? 'Visit booked' : 'Book a video visit'}</h2>
          </div>
          <button type="button" className="tk-btn tk-btn-ghost tk-icon-btn" onClick={onClose} aria-label="Close"><Icon name="x" /></button>
        </div>

        {booked ? (
          <>
            <div className="tk-drawer-body">
              <div className="tk-success-mark"><Icon name="check" size={28} strokeWidth={2.4} /></div>
              <div>
                <h2>Send the link to {booked.patientName}</h2>
                <p className="tk-muted">They check their camera, give consent and wait for you. The visit appears in the waiting room when they arrive.</p>
              </div>
              <ShareLink link={booked.link} patientName={booked.patientName} />
              <div className="tk-notice tk-notice-info"><Icon name="lock" /><span>The link is personal to this patient. Anyone with it can open their visit, so send it only to them.</span></div>
            </div>
            <div className="tk-drawer-foot">
              <button type="button" className="tk-btn" onClick={() => { setBooked(null); setForm({ ...blank(), doctorName: form.doctorName }); }}><Icon name="plus" /> Book another</button>
              <button type="button" className="tk-btn tk-btn-primary" onClick={onClose}>Done</button>
            </div>
          </>
        ) : (
          <form onSubmit={submit} style={{ display: 'contents' }}>
            <div className="tk-drawer-body">
              <label className="tk-field"><span>Patient name</span>
                <input className="tk-input" autoFocus value={form.patientName} onChange={set('patientName')} required placeholder="Full name" />
              </label>
              <label className="tk-field"><span>Doctor</span>
                <input className="tk-input" value={form.doctorName} onChange={set('doctorName')} required placeholder="e.g. Dr. Ravi Rao" />
              </label>
              <label className="tk-field"><span>Reason for visit <span className="tk-field-hint">(optional, shown to the doctor)</span></span>
                <textarea className="tk-input" rows={2} value={form.reason} onChange={set('reason')} placeholder="e.g. Follow-up: blood pressure review" />
              </label>
              <div className="tk-field">
                <span>Connection</span>
                <div className="tk-choices" role="radiogroup" aria-label="Connection">
                  {CONNECTION.map((c) => (
                    <button key={c.id} type="button" role="radio" aria-checked={form.connection === c.id} className="tk-choice" style={{ padding: 12 }}
                      onClick={() => setForm({ ...form, connection: c.id })}>
                      <span className="tk-choice-radio" />
                      <span className="tk-choice-text"><span className="tk-choice-title">{c.label}</span><span className="tk-choice-desc">{c.hint}</span></span>
                    </button>
                  ))}
                </div>
              </div>
              {signs && (
                <label className="tk-choice" style={{ padding: 12, cursor: 'pointer' }}>
                  <input type="checkbox" checked={form.signLanguage} onChange={(e) => setForm({ ...form, signLanguage: e.target.checked })} />
                  <span className="tk-choice-text">
                    <span className="tk-choice-title">Sign language</span>
                    <span className="tk-choice-desc">
                      An avatar signs what is said in English, in {signs === 'bsl' ? 'British Sign Language (BSL)' : 'American Sign Language (ASL)'}.
                      {signs === 'asl-both' && ' The patient’s own signing becomes captions (beta).'}
                    </span>
                  </span>
                </label>
              )}
              <div className="tk-row">
                <label className="tk-field"><span>Patient speaks</span>
                  <select className="tk-input" value={form.patientLanguage} onChange={set('patientLanguage')}>
                    {LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                  </select>
                </label>
                <label className="tk-field"><span>Doctor speaks</span>
                  <select className="tk-input" value={form.doctorLanguage} onChange={set('doctorLanguage')}>
                    {LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                  </select>
                </label>
              </div>
              {error && <div className="tk-notice tk-notice-danger" role="alert"><Icon name="alert" /><span>{error}</span></div>}
            </div>
            <div className="tk-drawer-foot">
              <button type="button" className="tk-btn tk-btn-ghost" onClick={onClose}>Cancel</button>
              <button type="submit" className="tk-btn tk-btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create visit link'}</button>
            </div>
          </form>
        )}
      </aside>
    </>
  );
}

// The server records the patient as the consent giver when nobody answered for them; show a helper only otherwise.
const helperName = (visit: DeskVisit) => (visit.consent?.relationship && visit.consent.relationship !== 'self' ? visit.consent.givenBy : '');

function ConsentChip({ consent }: { consent: Pick<Consent, 'recording'> | null }) {
  if (!consent) return null;
  return consent.recording
    ? <span className="tk-chip tk-chip-ok"><Icon name="record" size={12} strokeWidth={3} /> Recording allowed</span>
    : <span className="tk-chip tk-chip-neutral"><Icon name="lock" size={12} strokeWidth={2.2} /> No recording</span>;
}

function VisitRow({ visit, now, onAdmit, busy }: { visit: DeskVisit; now: number; onAdmit: (visit: DeskVisit) => void; busy: boolean }) {
  const waiting = visit.status === 'waiting';
  const live = visit.status === 'in_consult';
  return (
    <article className={`tk-visit ${waiting ? 'tk-visit-waiting' : ''} ${live ? 'tk-visit-live' : ''}`}>
      <Avatar name={visit.patientName} size={42} tone={waiting ? 'warm' : live ? 'accent' : 'neutral'} />
      <div className="tk-visit-main">
        <div className="tk-visit-name">
          {visit.patientName}
          {visit.flags?.includes('recording_without_consent') && <span className="tk-chip tk-chip-danger"><Icon name="alert" size={12} /> Recorded without consent</span>}
        </div>
        <div className="tk-visit-reason">{visit.reason || 'No reason given'}</div>
      </div>
      <div className="tk-visit-meta">
        <span><Icon name="stethoscope" size={14} />{visit.doctorName}</span>
        {waiting && <span><Icon name="clock" size={14} />Waiting {since(visit.waitingSince, now)}</span>}
        {live && <span><Icon name="video" size={14} />In consult</span>}
        {visit.status === 'booked' && <span><Icon name="clock" size={14} />Link sent {since(visit.createdAt, now)} ago</span>}
        {visit.audioOnly && <span><Icon name="headphones" size={14} />Audio only</span>}
        {helperName(visit) && <span><Icon name="users" size={14} />With {helperName(visit)}</span>}
        <ConsentChip consent={visit.consent} />
      </div>
      <div className="tk-visit-end">
        {waiting && visit.queuePosition && <span className="tk-chip tk-chip-warn">#{visit.queuePosition} for {visit.doctorName.split(' ').slice(-1)[0]}</span>}
        {(waiting || live) && (
          <button type="button" className={`tk-btn ${waiting ? 'tk-btn-primary' : ''} tk-btn-small`} disabled={busy} onClick={() => onAdmit(visit)}>
            <Icon name="video" size={15} /> {waiting ? 'Admit' : 'Rejoin'}
          </button>
        )}
        {visit.status === 'booked' && <span className="tk-chip tk-chip-neutral">Not arrived</span>}
      </div>
    </article>
  );
}

function Group({ title, count, live, children, empty }: { title: string; count: number; live?: boolean; children: ReactNode; empty?: string }) {
  return (
    <section className="tk-group">
      <div className="tk-group-head"><h2>{title}</h2><span className={`tk-count ${live && count ? 'tk-count-live' : ''}`}>{count}</span></div>
      {count ? children : <div className="tk-group-empty">{empty}</div>}
    </section>
  );
}

interface ActiveVisit { visit: DeskVisit; creds: RoomCreds; startedAt: string }

function Consult({ active, token, onBack, onEnd }: { active: ActiveVisit; token: string; onBack: () => void; onEnd: () => void }) {
  const now = useNow(1000);
  const [confirming, setConfirming] = useState(false);
  const { visit, creds, startedAt } = active;
  return (
    <main className="tk-consult">
      <LazyConsultRoom creds={creds} />
      <div className="tk-consult-side">
        <div className="tk-consult-head">
          <div className="tk-consult-patient">
            <Avatar name={visit.patientName} size={44} />
            <div className="tk-consult-patient-text">
              <h2>{visit.patientName}</h2>
              <p className="tk-muted">{visit.reason || 'No reason given'}</p>
            </div>
            <span className="tk-timer" aria-label="Visit length"><Icon name="clock" size={15} />{clock(startedAt, now)}</span>
          </div>
          <div className="tk-actions">
            <ConsentChip consent={{ recording: creds.recordingConsent }} />
            {helperName(visit) && <span className="tk-chip tk-chip-neutral"><Icon name="users" size={12} /> With {helperName(visit)} ({visit.consent?.relationship})</span>}
            {visit.audioOnly && <span className="tk-chip tk-chip-neutral"><Icon name="headphones" size={12} /> Audio only</span>}
          </div>
          <div className="tk-actions">
            <button type="button" className="tk-btn tk-btn-small tk-btn-ghost" onClick={onBack}><Icon name="arrowLeft" size={15} /> Queue</button>
            <span style={{ flex: 1 }} />
            {confirming ? (
              <>
                <button type="button" className="tk-btn tk-btn-small" onClick={() => setConfirming(false)}>Keep going</button>
                <button type="button" className="tk-btn tk-btn-small tk-btn-danger" onClick={onEnd}>End for both</button>
              </>
            ) : (
              <button type="button" className="tk-btn tk-btn-small tk-btn-danger" onClick={() => setConfirming(true)}>End visit</button>
            )}
          </div>
        </div>
        <div className="tk-consult-scroll">
          <NoteEditor visit={visit} token={token} />
        </div>
      </div>
    </main>
  );
}

export default function DeskPage() {
  const clinicName = useClinicName();
  const [token, setToken] = useState(readToken);
  const [visits, setVisits] = useState<DeskVisit[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [active, setActive] = useState<ActiveVisit | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const now = useNow(15000);

  const signOut = useCallback(() => { try { sessionStorage.removeItem('tk-desk'); } catch { /* ignore */ } setToken(null); setActive(null); }, []);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      setVisits((await api<{ visits: DeskVisit[] }>('GET', '/api/visits', { token })).visits);
      setLoaded(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) signOut(); else setError(messageOf(e));
    }
  }, [token, signOut]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  const admit = async (visit: DeskVisit) => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const creds = await api<RoomCreds>('POST', `/api/visits/${visit.id}/admit`, { token });
      setActive({ visit, creds, startedAt: visit.admittedAt || new Date().toISOString() });
      refresh();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const complete = async (visit: DeskVisit) => {
    if (!token) return;
    try {
      await api('POST', `/api/visits/${visit.id}/complete`, { token });
      setActive(null);
      refresh();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  if (!token) return <SignIn clinicName={clinicName} onSignedIn={setToken} />;
  if (active) return <Consult active={active} token={token} onBack={() => setActive(null)} onEnd={() => complete(active.visit)} />;

  const staff = staffFromToken(token);
  const byWait = (a: DeskVisit, b: DeskVisit) => (a.waitingSince || '').localeCompare(b.waitingSince || '');
  const waiting = visits.filter((v) => v.status === 'waiting').sort(byWait);
  const live = visits.filter((v) => v.status === 'in_consult');
  const booked = visits.filter((v) => v.status === 'booked');
  const longestWait = waiting[0] ? since(waiting[0].waitingSince, now) : '—';
  const hour = new Date(now).getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <Shell
      clinicName={clinicName}
      context="Clinic desk"
      end={(
        <>
          <span className="tk-who"><Avatar name={staff || 'Desk'} size={28} tone="neutral" /><span className="tk-who-name">{staff || 'Clinic desk'}</span></span>
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-small" onClick={signOut}><Icon name="logout" size={15} /> Sign out</button>
        </>
      )}
    >
      <main className="tk-page tk-desk">
        <div className="tk-desk-head">
          <div>
            <p className="tk-eyebrow">{new Date(now).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1>{greeting}{staff ? `, ${staff.split(/[\s,]/)[0]}` : ''}</h1>
          </div>
          <button type="button" className="tk-btn tk-btn-primary" onClick={() => setDrawer(true)}><Icon name="plus" /> New visit</button>
        </div>

        <div className="tk-stats">
          <div className={`tk-stat ${waiting.length ? 'tk-stat-live' : ''}`}><span className="tk-stat-label"><span className="tk-stat-icon"><Icon name="users" size={15} /></span>Waiting now</span><span className="tk-stat-value">{waiting.length}</span></div>
          <div className="tk-stat"><span className="tk-stat-label"><span className="tk-stat-icon"><Icon name="video" size={15} /></span>In consult</span><span className="tk-stat-value">{live.length}</span></div>
          <div className="tk-stat"><span className="tk-stat-label"><span className="tk-stat-icon"><Icon name="calendar" size={15} /></span>Links sent</span><span className="tk-stat-value">{booked.length}</span></div>
          <div className="tk-stat"><span className="tk-stat-label"><span className="tk-stat-icon"><Icon name="clock" size={15} /></span>Longest wait</span><span className="tk-stat-value">{longestWait}</span></div>
        </div>

        {error && (
          <div className="tk-notice tk-notice-danger" role="alert">
            <Icon name="alert" /><span style={{ flex: 1 }}>{error}</span>
            <button type="button" className="tk-btn tk-btn-ghost tk-icon-btn" style={{ width: 24, height: 24 }} onClick={() => setError('')} aria-label="Dismiss"><Icon name="x" size={14} /></button>
          </div>
        )}

        {loaded && visits.length === 0 ? (
          <div className="tk-empty">
            <div className="tk-empty-icon"><Icon name="calendar" size={24} /></div>
            <h2>No visits yet</h2>
            <p className="tk-muted">Book a visit and send the link to your patient. They appear here when they arrive.</p>
            <button type="button" className="tk-btn tk-btn-primary" onClick={() => setDrawer(true)}><Icon name="plus" /> Book the first visit</button>
          </div>
        ) : (
          <div className="tk-queue">
            <Group title="Waiting room" count={waiting.length} live empty="Nobody is waiting. Patients appear here as soon as they give consent.">
              {waiting.map((v) => <VisitRow key={v.id} visit={v} now={now} onAdmit={admit} busy={busy} />)}
            </Group>
            {live.length > 0 && (
              <Group title="In consult" count={live.length}>
                {live.map((v) => <VisitRow key={v.id} visit={v} now={now} onAdmit={admit} busy={busy} />)}
              </Group>
            )}
            <Group title="Link sent, not arrived" count={booked.length} empty="Every booked patient has arrived.">
              {booked.map((v) => <VisitRow key={v.id} visit={v} now={now} onAdmit={admit} busy={busy} />)}
            </Group>
          </div>
        )}
      </main>
      {drawer && <NewVisitDrawer token={token} onClose={() => setDrawer(false)} onBooked={refresh} />}
    </Shell>
  );
}
