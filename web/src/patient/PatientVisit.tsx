import { useEffect, useRef, useState } from 'react';
import { api, ApiError, fill, messageOf } from '../api.ts';
import LazyConsultRoom from '../room/LazyConsultRoom.tsx';
import type { ConsentTemplate, PatientView, RoomCreds } from '../types.ts';
import Shell from '../ui/Shell.tsx';
import Icon, { Avatar } from '../ui/Icon.tsx';

type Step = 'check' | 'consent' | 'waiting';
const STEPS: [id: Step, label: string][] = [['check', 'Devices'], ['consent', 'Consent'], ['waiting', 'Waiting room']];

function Steps({ current }: { current: Step }) {
  const index = STEPS.findIndex(([id]) => id === current);
  return (
    <ol className="tk-steps" aria-label={`Step ${index + 1} of ${STEPS.length}`}>
      {STEPS.map(([id, label], i) => (
        <li key={id} className={`tk-step ${i < index ? 'tk-step-done' : ''} ${i === index ? 'tk-step-current' : ''}`} aria-current={i === index ? 'step' : undefined}>
          <span className="tk-step-bar" />
          <span>{i < index ? '✓ ' : ''}{label}</span>
        </li>
      ))}
    </ol>
  );
}

function VisitCard({ visit }: { visit: PatientView }) {
  return (
    <div className="tk-visit-card">
      <Avatar name={visit.doctorName} size={46} />
      <div className="tk-visit-card-text">
        <span className="tk-visit-card-title">{visit.audioOnly ? 'Audio visit' : 'Video visit'} with {visit.doctorName}</span>
        <span className="tk-muted">{visit.clinicName}{visit.patientName ? ` · for ${visit.patientName}` : ''}</span>
      </div>
    </div>
  );
}

/** Live microphone level, so the patient can see the mic works before the visit. */
function useMicLevel(stream: MediaStream | null) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!stream || !stream.getAudioTracks().length) return undefined;
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    let frame = 0;
    let last = 0;
    const loop = (t: number) => {
      frame = requestAnimationFrame(loop);
      if (t - last < 90) return;
      last = t;
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      setLevel(Math.min(1, peak / 64));
    };
    frame = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(frame); ctx.close().catch(() => {}); };
  }, [stream]);
  return level;
}

function Meter({ level }: { level: number }) {
  const bars = 8;
  return (
    <span className="tk-meter" aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => <i key={i} className={level * bars > i + 0.4 ? 'on' : ''} style={{ height: `${30 + (i / bars) * 70}%` }} />)}
    </span>
  );
}

type Devices = 'asking' | 'ok' | 'blocked';

function DeviceStatus({ state, okText }: { state: Devices; okText?: string }) {
  if (state === 'ok') return <span className="tk-chip tk-chip-ok"><Icon name="check" size={12} strokeWidth={2.6} /> {okText}</span>;
  if (state === 'blocked') return <span className="tk-chip tk-chip-danger">Blocked</span>;
  return <span className="tk-chip tk-chip-neutral">Checking…</span>;
}

function DeviceCheck({ audioOnly, onDone }: { audioOnly: boolean; onDone: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [state, setState] = useState<Devices>('asking');
  const level = useMicLevel(stream);

  useEffect(() => {
    let current: MediaStream | undefined;
    navigator.mediaDevices?.getUserMedia({ audio: true, video: !audioOnly })
      .then((s) => {
        current = s;
        setStream(s);
        if (videoRef.current) videoRef.current.srcObject = s;
        setState('ok');
      })
      .catch(() => setState('blocked'));
    return () => current?.getTracks().forEach((t) => t.stop());
  }, [audioOnly]);

  return (
    <div className="tk-card tk-fade-in">
      <div>
        <h1>Check your {audioOnly ? 'microphone' : 'camera and microphone'}</h1>
        <p className="tk-lede">Make sure {audioOnly ? 'the doctor can hear you' : 'the doctor can see and hear you'}. It takes a few seconds.</p>
      </div>
      {!audioOnly && (
        <div className="tk-preview-wrap">
          <video ref={videoRef} className="tk-preview" autoPlay playsInline muted />
          {state !== 'ok' && (
            <div className="tk-preview-empty">
              <Icon name={state === 'blocked' ? 'alert' : 'video'} size={28} />
              <span>{state === 'blocked' ? 'Camera not available' : 'Allow camera access when your browser asks'}</span>
            </div>
          )}
          {state === 'ok' && <span className="tk-preview-tag"><span className="tk-dot" style={{ background: '#34d399' }} /> You</span>}
        </div>
      )}
      <div className="tk-device-list">
        {!audioOnly && (
          <div className="tk-device">
            <span className="tk-device-icon"><Icon name="video" size={17} /></span>
            <span className="tk-device-name">Camera</span>
            <DeviceStatus state={state} okText="Working" />
          </div>
        )}
        <div className="tk-device">
          <span className="tk-device-icon"><Icon name="mic" size={17} /></span>
          <span className="tk-device-name">Microphone {state === 'ok' && <span className="tk-muted tk-small">· say something</span>}</span>
          {state === 'ok' ? <Meter level={level} /> : <DeviceStatus state={state} />}
        </div>
      </div>
      {state === 'blocked' && (
        <div className="tk-notice tk-notice-warn" role="alert">
          <Icon name="alert" />
          <span>Your browser blocked the {audioOnly ? 'microphone' : 'camera or microphone'}. Tap the lock or camera icon next to the address, allow access, then reload this page. You can still continue and fix it later.</span>
        </div>
      )}
      <div className="tk-notice tk-notice-info"><Icon name="wifi" /><span>On a weak connection the call uses low-data video. You can turn your camera off at any time to save data.</span></div>
      <button type="button" className="tk-btn tk-btn-primary tk-btn-lg tk-btn-block" onClick={onDone}>
        {state === 'blocked' ? 'Continue anyway' : 'Continue'} <Icon name="arrowRight" />
      </button>
    </div>
  );
}

function Consent({ visit, template, token, onDone }: { visit: PatientView; template: ConsentTemplate; token: string; onDone: (visit: PatientView) => void }) {
  const [consult, setConsult] = useState(false);
  const [helper, setHelper] = useState(false);
  const [givenBy, setGivenBy] = useState('');
  const [relationship, setRelationship] = useState('');
  const [recording, setRecording] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const values = { doctorName: visit.doctorName, clinicName: visit.clinicName };
  const ready = consult && recording !== null && (!helper || givenBy.trim());

  const submit = async () => {
    setError('');
    setBusy(true);
    try {
      const next = await api<PatientView>('POST', `/api/visits/${visit.id}/consent`, {
        token,
        body: { consult: true, recording, version: template.version, givenBy: helper ? givenBy : '', relationship: helper ? relationship : 'self' },
      });
      onDone(next);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <div className="tk-card tk-fade-in">
      <div>
        <h1>Before you join</h1>
        <p className="tk-lede">Two quick choices. Your answers are saved with the time you make them.</p>
      </div>

      <section className="tk-consent-block">
        <h2>{template.consult.title}</h2>
        <ul className="tk-points">{template.consult.points.map((p) => <li key={p}><Icon name="check" size={16} strokeWidth={2.4} /><span>{fill(p, values)}</span></li>)}</ul>
        <label className="tk-check">
          <input type="checkbox" checked={consult} onChange={(e) => setConsult(e.target.checked)} />
          <span><strong>{template.consult.agree}</strong></span>
        </label>
        <label className="tk-switch">
          <span className="tk-switch-text">I am answering for the patient<span className="tk-muted tk-small">Family member, caregiver or guardian</span></span>
          <input type="checkbox" checked={helper} onChange={(e) => setHelper(e.target.checked)} />
        </label>
        {helper && (
          <div className="tk-row tk-fade-in">
            <label className="tk-field"><span>Your name</span><input className="tk-input" value={givenBy} onChange={(e) => setGivenBy(e.target.value)} /></label>
            <label className="tk-field"><span>Relationship to the patient</span><input className="tk-input" placeholder="e.g. daughter" value={relationship} onChange={(e) => setRelationship(e.target.value)} /></label>
          </div>
        )}
      </section>

      <hr className="tk-divider" style={{ height: 1, background: 'var(--tk-line)', border: 0, margin: 0 }} />

      <section className="tk-consent-block">
        <h2>{template.recording.title}</h2>
        <ul className="tk-points">{template.recording.points.map((p) => <li key={p}><Icon name="shield" size={16} /><span>{fill(p, values)}</span></li>)}</ul>
        <div className="tk-choices" role="radiogroup" aria-label={template.recording.title}>
          <button type="button" role="radio" aria-checked={recording === true} className="tk-choice" onClick={() => setRecording(true)}>
            <span className="tk-choice-radio" />
            <span className="tk-choice-text"><span className="tk-choice-title">{template.recording.agree}</span><span className="tk-choice-desc">The doctor gets a drafted note to check, so they can focus on you.</span></span>
          </button>
          <button type="button" role="radio" aria-checked={recording === false} className="tk-choice" onClick={() => setRecording(false)}>
            <span className="tk-choice-radio" />
            <span className="tk-choice-text"><span className="tk-choice-title">{template.recording.decline}</span><span className="tk-choice-desc">Nothing is recorded. The doctor writes the note themselves.</span></span>
          </button>
        </div>
      </section>

      {error && <div className="tk-notice tk-notice-danger" role="alert"><Icon name="alert" /><span>{error}</span></div>}
      <button type="button" className="tk-btn tk-btn-primary tk-btn-lg tk-btn-block" disabled={!ready || busy} onClick={submit}>
        {busy ? 'Saving…' : 'Join the waiting room'} {!busy && <Icon name="arrowRight" />}
      </button>
      {!ready && <p className="tk-muted tk-small" style={{ textAlign: 'center' }}>{!consult ? 'Agree to the video consultation to continue.' : recording === null ? 'Choose whether the visit may be recorded.' : 'Add your name to continue.'}</p>}
      <p className="tk-foot-note"><Icon name="lock" size={13} /> Consent version {template.version}</p>
    </div>
  );
}

function Waiting({ visit }: { visit: PatientView }) {
  const ahead = visit.queuePosition && visit.queuePosition > 1 ? visit.queuePosition - 1 : 0;
  return (
    <div className="tk-card tk-center tk-fade-in">
      <div className="tk-wait-hero">
        <div className="tk-wait-ring"><Avatar name={visit.doctorName} size={84} /></div>
        <div>
          <h1>{ahead ? 'You are in the waiting room' : 'You are next'}</h1>
          <p className="tk-wait-position">
            {ahead
              ? <><strong>{ahead} {ahead === 1 ? 'patient is' : 'patients are'}</strong> ahead of you. {visit.doctorName} will let you in soon.</>
              : <>{visit.doctorName} will let you in shortly.</>}
          </p>
        </div>
      </div>
      <div className="tk-tips">
        <div className="tk-tip"><Icon name="sun" /><span>Sit facing a window or a lamp, so the doctor can see you clearly.</span></div>
        <div className="tk-tip"><Icon name="headphones" /><span>A quiet room, or earphones, helps you both hear well.</span></div>
        <div className="tk-tip"><Icon name="file" /><span>Keep your medicines and any reports close by.</span></div>
      </div>
      <p className="tk-foot-note"><span className="tk-dot" style={{ background: 'var(--tk-ok)' }} /> Keep this page open. It moves into the consultation by itself.</p>
    </div>
  );
}

export default function PatientVisit({ visitId, token }: { visitId: string; token: string | null }) {
  const [visit, setVisit] = useState<PatientView | null>(null);
  const [template, setTemplate] = useState<ConsentTemplate | null>(null);
  const [step, setStep] = useState<Step | 'loading' | 'room' | 'done'>('loading');
  const [creds, setCreds] = useState<RoomCreds | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) { setError('This visit link is incomplete. Ask the clinic to send it again.'); return; }
    Promise.all([api<PatientView>('GET', `/api/visits/${visitId}`, { token }), api<ConsentTemplate>('GET', '/api/consent-template')])
      .then(([v, t]) => {
        setVisit(v);
        setTemplate(t);
        setStep(v.status === 'booked' ? 'check' : v.status === 'completed' ? 'done' : 'waiting');
      })
      .catch((e) => setError(e instanceof ApiError && e.status === 401 ? 'This visit link has expired. Ask the clinic for a new one.' : messageOf(e)));
  }, [visitId, token]);

  // While waiting, poll until the doctor admits the patient, then fetch room credentials once.
  useEffect(() => {
    if (step !== 'waiting' || !token) return undefined;
    let stopped = false;
    const tick = async () => {
      try {
        const v = await api<PatientView>('GET', `/api/visits/${visitId}`, { token });
        if (stopped) return;
        setVisit(v);
        if (v.status === 'in_consult') {
          const c = await api<RoomCreds>('POST', `/api/visits/${visitId}/join`, { token });
          if (!stopped) { setCreds(c); setStep('room'); }
        } else if (v.status === 'completed') {
          setStep('done');
        }
      } catch (e) {
        if (!stopped && !(e instanceof ApiError && e.status === 409)) setError(messageOf(e));
      }
    };
    tick();
    const timer = setInterval(tick, 4000);
    return () => { stopped = true; clearInterval(timer); };
  }, [step, visitId, token]);

  if (step === 'room' && creds && !error) return <LazyConsultRoom creds={creds} title={visit?.doctorName} onLeave={() => setStep('done')} />;

  let body;
  if (error) {
    body = (
      <div className="tk-card tk-center tk-fade-in">
        <div className="tk-error-mark"><Icon name="alert" size={28} /></div>
        <h1>We could not open your visit</h1>
        <p className="tk-lede">{error}</p>
      </div>
    );
  } else if (step === 'loading' || !visit || !template || !token) {
    body = <div className="tk-card tk-center"><div className="tk-spinner" style={{ borderColor: 'var(--tk-line)', borderTopColor: 'var(--tk-accent)' }} /><p className="tk-muted">Opening your visit…</p></div>;
  } else if (step === 'check') {
    body = <DeviceCheck audioOnly={visit.audioOnly} onDone={() => setStep('consent')} />;
  } else if (step === 'consent') {
    body = <Consent visit={visit} template={template} token={token} onDone={(v) => { setVisit(v); setStep('waiting'); }} />;
  } else if (step === 'waiting') {
    body = <Waiting visit={visit} />;
  } else {
    body = (
      <div className="tk-card tk-center tk-fade-in">
        <div className="tk-done-mark"><Icon name="check" size={34} strokeWidth={2.4} /></div>
        <h1>Your visit has ended</h1>
        <p className="tk-lede">Thank you. {visit?.clinicName} will share your notes and any prescription once {visit?.doctorName || 'the doctor'} has signed them.</p>
        <p className="tk-muted">You can close this page.</p>
      </div>
    );
  }

  const current = !error && STEPS.find(([id]) => id === step)?.[0];
  return (
    <Shell clinicName={visit?.clinicName} end={<span className="tk-secure"><Icon name="lock" size={14} /> Private visit</span>}>
      <main className="tk-page tk-patient">
        {current && <Steps current={current} />}
        {current && visit && <VisitCard visit={visit} />}
        {body}
      </main>
    </Shell>
  );
}
