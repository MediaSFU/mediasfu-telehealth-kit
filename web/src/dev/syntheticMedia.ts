/**
 * Synthetic camera and microphone for testing the kit without real devices (CI, headless browsers, a laptop with
 * no camera). Same approach as mediasfu.com's showcase harness: sources are installed at navigator.mediaDevices, so the
 * SDK receives ordinary MediaStreams.
 *
 * Off unless BOTH hold: the page is on localhost, and the URL asks for it with ?synthetic=patient or ?synthetic=doctor
 * (remembered for the tab, so it survives the move from /desk into a consult). A public deployment can never be
 * switched into fake media.
 *
 * The camera shows the role, a moving bar and a frame counter (a frozen track is visible). The microphone plays a short
 * spoken clip on a loop (public/dev/<role>-speech.wav), so transcription and the AI scribe have real speech to work with.
 */
type Role = 'patient' | 'doctor';
const KEY = 'tk-synthetic';
const isRole = (value: string | null): value is Role => value === 'patient' || value === 'doctor';

function requestedRole(): Role | null {
  const host = window.location.hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) return null;
  const fromUrl = new URLSearchParams(window.location.search).get('synthetic');
  try {
    if (isRole(fromUrl)) sessionStorage.setItem(KEY, fromUrl);
    if (fromUrl === 'off') sessionStorage.removeItem(KEY);
    const stored = sessionStorage.getItem(KEY);
    return isRole(stored) ? stored : null;
  } catch {
    return isRole(fromUrl) ? fromUrl : null;
  }
}

function cameraStream(role: Role) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d')!;
  let frame = 0;
  const draw = () => {
    frame += 1;
    ctx.fillStyle = role === 'doctor' ? '#0f3b3a' : '#13233a';
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = '#2dd4bf';
    ctx.fillRect((frame * 6) % 640, 300, 80, 12);
    ctx.fillStyle = '#e8eef6';
    ctx.font = '600 44px system-ui, sans-serif';
    ctx.fillText(role === 'doctor' ? 'Synthetic doctor' : 'Synthetic patient', 40, 150);
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText(`LEFT · frame ${frame}`, 40, 200);
  };
  draw();
  const timer = setInterval(draw, 1000 / 12);
  const stream = canvas.captureStream(12);
  stream.getVideoTracks().forEach((t) => {
    const stop = t.stop.bind(t);
    t.stop = () => { clearInterval(timer); stop(); };
  });
  return stream;
}

async function micStream(role: Role) {
  const context = new AudioContext();
  const destination = context.createMediaStreamDestination();
  const response = await fetch(`/dev/${role}-speech.wav`);
  const buffer = await context.decodeAudioData(await response.arrayBuffer());
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.connect(destination);
  source.start();
  if (context.state === 'suspended') context.resume().catch(() => {});
  destination.stream.getAudioTracks().forEach((t) => {
    const stop = t.stop.bind(t);
    t.stop = () => { try { source.stop(); context.close(); } catch { /* already closed */ } stop(); };
  });
  return destination.stream;
}

export function installSyntheticMediaIfRequested() {
  const role = requestedRole();
  const devices = navigator.mediaDevices;
  if (!role || !devices) return null;
  const fake: Omit<MediaDeviceInfo, 'toJSON'>[] = [
    { deviceId: 'synthetic-camera', kind: 'videoinput', label: `Synthetic ${role} camera`, groupId: 'synthetic' },
    { deviceId: 'synthetic-mic', kind: 'audioinput', label: `Synthetic ${role} microphone`, groupId: 'synthetic' },
  ];
  devices.enumerateDevices = async () => fake.map((d) => ({ ...d, toJSON: () => d }));
  devices.getUserMedia = async (constraints = {}) => {
    const stream = new MediaStream();
    if (constraints.video) cameraStream(role).getVideoTracks().forEach((t) => stream.addTrack(t));
    if (constraints.audio) (await micStream(role)).getAudioTracks().forEach((t) => stream.addTrack(t));
    return stream;
  };
  console.info(`[telehealth-kit] synthetic ${role} camera and microphone installed (localhost only)`);
  return role;
}
