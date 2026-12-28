import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps, MutableRefObject } from 'react';
import { ModernMediasfuGeneric, ModernRecordingModal, ControlButtonsComponent, checkLimitsAndMakeRequest } from 'mediasfu-reactjs';
import type { HeadlessParameters, MediasfuUICustomOverrides } from 'mediasfu-reactjs';
import 'bootstrap/dist/css/bootstrap.min.css';
import type { RoomCreds } from '../types.ts';
import Icon, { Avatar } from '../ui/Icon.tsx';

type PreJoin = Parameters<NonNullable<ComponentProps<typeof ModernMediasfuGeneric>['PrejoinPage']>>[0];
export interface ConsultRoomProps { creds: RoomCreds; title?: string; onLeave?: () => void }
type Recording = 'off' | 'on' | 'paused';

const RETRY_AFTER_MS = 4000;

/**
 * Connects with credentials the kit server handed out (room name, per-room secret, media link).
 * Replaces the SDK's pre-join wizard, so nobody types a room ID and no API key reaches the browser.
 */
function AutoConnect({ parameters, creds, tries }: { parameters: PreJoin['parameters']; creds: RoomCreds; tries: MutableRefObject<number> }) {
  // The patient is let in the moment the doctor clicks Admit, sometimes a second before the doctor's own page is in the
  // room. MediaSFU then turns the patient away and the SDK comes back here: wait a little and try again.
  const [early] = useState(() => tries.current > 0);
  const latest = useRef(parameters);
  latest.current = parameters;
  useEffect(() => {
    const timer = setTimeout(() => {
      tries.current += 1;
      checkLimitsAndMakeRequest({
        apiUserName: creds.roomName,
        apiToken: creds.secret,
        link: creds.link,
        userName: creds.userName,
        parameters: latest.current,
      });
    }, early ? RETRY_AFTER_MS : 0);
    return () => clearTimeout(timer);
  }, [creds, early, tries]);
  return <div className="tk-connecting" role="status"><div className="tk-spinner" /><span>{early ? 'Waiting for the other side to come in…' : 'Connecting to the consult room…'}</span></div>;
}

/** Shown instead of the recording controls when the patient declined recording. */
function RecordingDeclined({ isRecordingModalVisible, onClose }: ComponentProps<typeof ModernRecordingModal>) {
  if (!isRecordingModalVisible) return null;
  return (
    <div className="tk-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="tk-declined-title">
      <div className="tk-modal">
        <div className="tk-modal-icon"><Icon name="lock" size={22} /></div>
        <h2 id="tk-declined-title">Recording is off for this visit</h2>
        <p>The patient chose not to be recorded, so recording and AI-drafted notes are unavailable. You can still write the note yourself.</p>
        <button type="button" className="tk-btn tk-btn-primary" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

// Controls a two- or three-person consult never needs. Hiding them keeps the bar to one row on a laptop with the notes
// panel open (the full modern bar is about 1,040px wide).
const HIDDEN_CONTROLS = new Set(['Display', 'Requests', 'Polls', 'Rooms']);
const HIDDEN_ICONS = new Set(['tv', 'square-poll-vertical', 'poll', 'object-ungroup']);
type Buttons = ComponentProps<typeof ControlButtonsComponent>['buttons'];
const consultControls = (buttons: Buttons = []): Buttons => buttons.map((b) => (HIDDEN_CONTROLS.has(b?.name ?? '') || HIDDEN_ICONS.has(b?.icon?.iconName ?? '') ? { ...b, show: false } : b));

function RecordingPill({ state, consent }: { state: Recording; consent: boolean }) {
  if (state === 'on') return <span className="tk-rec tk-rec-on" role="status"><span className="tk-dot" /> Recording</span>;
  if (state === 'paused') return <span className="tk-rec tk-rec-paused" role="status"><span className="tk-dot" /> Recording paused</span>;
  return (
    <span className="tk-rec" role="status" title={consent ? 'The patient has agreed to recording' : 'The patient declined recording'}>
      <span className="tk-dot" /> Not recording{consent ? '' : ' · declined'}
    </span>
  );
}

export default function ConsultRoom({ creds, title, onLeave }: ConsultRoomProps) {
  const [recording, setRecording] = useState<Recording>('off');

  // The SDK pushes its state here; only the recording state is kept, so the banner is always truthful.
  const updateSourceParameters = useCallback((p: HeadlessParameters) => {
    const next = p?.recordStarted && !p?.recordStopped ? (p.recordPaused ? 'paused' : 'on') : 'off';
    setRecording((prev) => (prev === next ? prev : next));
  }, []);

  const tries = useRef(0);
  const Prejoin = useMemo(() => function KitPrejoin(props: PreJoin) {
    return <AutoConnect parameters={props.parameters} creds={creds} tries={tries} />;
  }, [creds]);

  const uiOverrides = useMemo<MediasfuUICustomOverrides>(() => ({
    recordingModal: {
      render: (props) => (creds.recordingConsent ? <ModernRecordingModal {...props} /> : <RecordingDeclined {...props} />),
    },
    controlButtons: {
      render: (props) => <ControlButtonsComponent {...props} buttons={consultControls(props.buttons)} />,
    },
  }), [creds.recordingConsent]);

  const mock = creds.link === 'https://mock.invalid';

  // The SDK sizes its layout (and places its control bar) from the window, not its parent. Tell it which share of
  // the window the stage really has, so the banner, the desk side panel and the footer never push the controls offscreen.
  const stageRef = useRef<HTMLDivElement>(null);
  const [fractions, setFractions] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const measure = () => {
      const { width, height } = stage.getBoundingClientRect();
      if (!width || !height) return;
      const next = {
        w: Math.min(1, Math.round((width / window.innerWidth) * 1000) / 1000),
        // A few pixels of slack: the modern control bar draws a 1-2px border below its 40px row.
        h: Math.min(1, Math.floor((Math.max(0, height - 6) / window.innerHeight) * 1000) / 1000),
      };
      setFractions((prev) => (prev && prev.w === next.w && prev.h === next.h ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  return (
    <section className="tk-room" aria-label="Consult room">
      <div className="tk-room-bar">
        {title && <span className="tk-room-pill"><Avatar name={title} size={22} tone="dark" /> {title}</span>}
        <RecordingPill state={recording} consent={creds.recordingConsent} />
        {creds.audioOnly && <span className="tk-room-pill" title="Keep your camera off to save data. Tap the microphone to talk."><Icon name="headphones" size={14} /> Audio-only visit</span>}
        {creds.signLanguageNotice && <span className="tk-room-pill" role="status"><Icon name="alert" size={14} /> {creds.signLanguageNotice}</span>}
        {onLeave && <button type="button" className="tk-btn tk-btn-small tk-room-leave" onClick={onLeave}><Icon name="logout" size={15} /> Leave</button>}
      </div>
      <div className="tk-room-stage" ref={stageRef}>
        {mock ? (
          <div className="tk-connecting">
            <div className="tk-mock">
              <div className="tk-mock-tile"><Icon name="video" size={40} strokeWidth={1.5} /></div>
              <strong>Mock mode</strong>
              <span>The MediaSFU room for <strong>{creds.roomName}</strong> opens here when the server has real MediaSFU credentials.</span>
            </div>
          </div>
        ) : fractions && (
          <ModernMediasfuGeneric
            PrejoinPage={Prejoin}
            credentials={{ apiUserName: '', apiKey: '' }}
            updateSourceParameters={updateSourceParameters}
            uiOverrides={uiOverrides}
            containerWidthFraction={fractions.w}
            containerHeightFraction={fractions.h}
            containerStyle={{ width: '100%', height: '100%' }}
          />
        )}
      </div>
    </section>
  );
}
