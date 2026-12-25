import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateVisitNote, emptyVisitNote } from '../src/scribe.ts';

const scribeDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'scribe');

test('the scribe prompt fits the MediaSFU AI note taker limit (8000 characters)', () => {
  const prompt = fs.readFileSync(path.join(scribeDir, 'scribe-prompt.txt'), 'utf8');
  assert.ok(prompt.length <= 8000, `prompt is ${prompt.length} characters`);
});

test('the example scribe output is a valid draft note', () => {
  const md = fs.readFileSync(path.join(scribeDir, 'example-output.md'), 'utf8');
  const json = JSON.parse(md.match(/```json\s*([\s\S]*?)```/)?.[1] ?? '');
  assert.deepEqual(validateVisitNote(json), []);
  assert.equal(json.review.status, 'draft');
});

test('an empty note is valid; bad notes are explained', () => {
  assert.deepEqual(validateVisitNote(emptyVisitNote()), []);
  const errors = validateVisitNote({ ...emptyVisitNote(), prescriptionDraft: { items: [{ medicine: '' }], advice: [], investigations: [] }, review: { status: 'signed' } });
  assert.ok(errors.some((e) => e.includes('medicine is required')));
  assert.ok(errors.some((e) => e.includes('signed note needs')));
});
