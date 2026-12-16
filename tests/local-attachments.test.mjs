import { File } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeLocalFile, encodeLocalFile, MAX_LOCAL_FILE_BYTES, profileAttachmentUsage, safeAttachmentName } from '../src/core/local-attachments.js';

test('local file bytes round-trip without text decoding, including empty files', async () => {
  for (const source of [new Uint8Array(), Uint8Array.from([0, 255, 128, 1, 42])]) {
    const record = await encodeLocalFile(new File([source], 'sample.bin'));
    assert.deepEqual(decodeLocalFile(record), source);
  }
});

test('size and filename have safe limits and malformed stored bytes cannot be downloaded', async () => {
  await assert.rejects(encodeLocalFile(new File([new Uint8Array(MAX_LOCAL_FILE_BYTES + 1)], 'large.bin')), /256 KiB/);
  assert.equal(safeAttachmentName('CON.txt'), '_CON.txt');
  assert.equal(safeAttachmentName('../test:example.png'), '_test_example.png');
  assert.throws(() => decodeLocalFile({ bytes: 1, contentBase64: '/x==' }), /readable/);
  assert.throws(() => decodeLocalFile({ bytes: 1, contentBase64: 'Yg' }), /readable/);
});

test('the storage budget covers active, recycled and inactive-workspace bytes but not legacy records', () => {
  const task = { attachments: [{ bytes: 1, contentBase64: 'Yg==' }, { size: '10 KB' }] };
  assert.deepEqual(profileAttachmentUsage({ data: { tasks: [task], bin: [{ tasks: [task] }] }, inactive: { test: { data: { tasks: [task] } } } }), {
    bytes: 3,
    count: 3,
  });
});
