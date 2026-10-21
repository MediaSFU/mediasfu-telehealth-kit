import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModernMediasfuGeneric, ModernRecordingModal, ControlButtonsComponent, checkLimitsAndMakeRequest } from 'mediasfu-reactjs';
import 'bootstrap/dist/css/bootstrap.min.css';
import Icon, { Avatar } from '../ui/Icon.jsx';

/**
 * Connects with credentials the kit server handed out (room name, per-room secret, media link).
 * Replaces the SDK's pre-join wizard, so nobody types a room ID and no API key reaches the browser.
 */
function AutoConnect({ parameters, creds }) {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    checkLimitsAndMakeRequest({
      apiUserName: creds.roomName,
      apiToken: creds.secret,
      link: creds.link,
      userName: creds.userName,
      parameters,
    });
  }, [creds, parameters]);
  return <div className="tk-connecting"><div className="tk-spinner" /><span>Connecting to the consult room…</span></div>;
}

/** Shown instead of the recording controls when the patient declined recording. */
function RecordingDeclined({ isRecordingModalVisible, onClose }) {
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
const consultControls = (buttons = []) => buttons.map((b) => (HIDDEN_CONTROLS.has(b?.name) || HIDDEN_ICONS.has(b?.icon?.iconName) ? { ...b, show: false } : b));

function RecordingPill({ state, consent }) {
  if (state === 'on') return <span className="tk-rec tk-rec-on" role="status"><span className="tk-dot" /> Recording</span>;
  if (state === 'paused') return <span className="tk-rec tk-rec-paused" role="status"><span className="tk-dot" /> Recording paused</span>;
  return (
    <span className="tk-rec" role="status" title={consent ? 'The patient has agreed to recording' : 'The patient declined recording'}>
      <span className="tk-dot" /> Not recording{consent ? '' : ' · declined'}
    </span>
  );
}

export default function ConsultRoom({ creds, title, onLeave }) {
  const [recording, setRecording] = useState('off');

  // The SDK pushes its state here; only the recording state is kept, so the banner is always truthful.
  const updateSourceParameters = useCallback((p) => {
    const next = p?.recordStarted && !p?.recordStopped ? (p.recordPaused ? 'paused' : 'on') : 'off';
    setRecording((prev) => (prev === next ? prev : next));
  }, []);

  const Prejoin = useMemo(() => function KitPrejoin(props) {
    return <AutoConnect parameters={props.parameters} creds={creds} />;
  }, [creds]);

  const uiOverrides = useMemo(() => ({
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
  const stageRef = useRef(null);
  const [fractions, setFractions] = useState(null);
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
