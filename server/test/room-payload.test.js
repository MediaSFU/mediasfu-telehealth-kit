import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMediaSFUClient, roomUserName } from '../src/mediasfu.js';

const config = { mock: false, apiUserName: 'clinicuser', apiKey: 'k'.repeat(64), roomsEndpoint: 'https://rooms.example.test/v1/rooms/', region: 'asia', scribeConfig: '', webhookUrl: '' };

const capture = () => {
  const sent = [];
  const fetchImpl = async (_url, init) => {
    sent.push(JSON.parse(init.body));
    sent.at(-1).idempotencyKey = init.headers['Idempotency-Key'];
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

test('every visit creates its own room: one Idempotency-Key per visit, the same on a retry', async () => {
  const { sent, fetchImpl } = capture();
  const client = createMediaSFUClient(config, fetchImpl);
  const visit = { hostUserName: 'DrRao123', doctorName: 'Dr Rao', durationMinutes: 30 };
  await client.createConsultRoom({ ...visit, id: 'visit-one-1' });
  await client.createConsultRoom({ ...visit, id: 'visit-one-1' });
  await client.createConsultRoom({ ...visit, id: 'visit-two-2' });
  assert.equal(sent[0].idempotencyKey, 'visit-visit-one-1');
  assert.equal(sent[1].idempotencyKey, sent[0].idempotencyKey);
  assert.notEqual(sent[2].idempotencyKey, sent[0].idempotencyKey);
  for (const room of sent) assert.equal(room.meetingRoomParams.type, room.eventType);
});

test('room member names always meet MediaSFU rules', () => {
  const valid = /^[A-Za-z][A-Za-z0-9]{1,9}$/;
  for (const [name, role] of [['Dr Rao', 'doctor'], ['Dr. Priya Venkataraman', 'doctor'], ['Asha Test', 'patient'], ['  ', 'patient'], ['12 Jo', 'patient'], ['José', 'patient'], ['李', 'patient']]) {
    assert.match(roomUserName(name, role), valid, `${role} ${JSON.stringify(name)}`);
  }
});

test('sign language: off by default, a place for the avatar, and never a reason to block a visit', async () => {
  const visit = { id: 'v-1', hostUserName: 'DrRao123', patientUserName: 'Asha717', doctorName: 'Dr Rao', durationMinutes: 30 };
  const create = async (signLanguage, wanted) => {
    const { sent, fetchImpl } = capture();
    await createMediaSFUClient({ ...config, signLanguage }, fetchImpl).createConsultRoom({ ...visit, signLanguage: wanted });
    return sent[0];
  };
  for (const room of [await create(null, true), await create('asl', false), await create('asl', undefined)]) {
    assert.equal('signAssist' in room, false);
    assert.equal(room.capacity, 3);
  }
  const asl = await create('asl', true);
  assert.equal(asl.capacity, 4);
  assert.deepEqual(asl.signAssist, { signLanguage: 'ase', signers: [], avatar: true, required: false });
  assert.deepEqual((await create('bsl', true)).signAssist, { signLanguage: 'bfi', signers: [], avatar: true, required: false });
  const both = await create('asl-both', true);
  assert.deepEqual(both.signAssist.signers, ['Asha717']);
  assert.equal(both.meetingRoomParams.targetResolution, 'sd');
});
