import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMediaSFUClient, roomUserName } from '../src/mediasfu.js';

const config = { mock: false, apiUserName: 'clinicuser', apiKey: 'k'.repeat(64), roomsEndpoint: 'https://rooms.example.test/v1/rooms/', region: 'asia', scribeConfig: '', webhookUrl: '' };

const capture = () => {
  const sent = [];
  const fetchImpl = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, roomName: 'pmroom01', secret: 's'.repeat(64), link: 'https://media.example.test' }) };
  };
  return { sent, fetchImpl };
};

test('audio-only visits still get a video room (SDKs refuse the mic in mediaType "audio" rooms)', async () => {
  const { sent, fetchImpl } = capture();
  await createMediaSFUClient(config, fetchImpl).createConsultRoom({ hostUserName: 'DrRao123', doctorName: 'Dr Rao', durationMinutes: 30, audioOnly: true, videoQuality: 'qnhd' });
  assert.equal(sent[0].meetingRoomParams.mediaType, 'video');
  assert.equal(sent[0].meetingRoomParams.targetResolution, 'QnHD');
});

test('room member names always meet MediaSFU rules', () => {
  const valid = /^[A-Za-z][A-Za-z0-9]{1,9}$/;
  for (const [name, role] of [['Dr Rao', 'doctor'], ['Dr. Priya Venkataraman', 'doctor'], ['Asha Test', 'patient'], ['  ', 'patient'], ['12 Jo', 'patient'], ['José', 'patient'], ['李', 'patient']]) {
    assert.match(roomUserName(name, role), valid, `${role} ${JSON.stringify(name)}`);
  }
});
