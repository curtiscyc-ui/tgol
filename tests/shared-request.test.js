import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SHARED_REQUEST_BYTES, sharedBodyBytes, sharedSizeError } from '../src/core/shared-request.js';

test('request sizing counts UTF-8 bytes, not characters, at the server boundary', () => {
  const huge = JSON.stringify({ text: '漢'.repeat(350000) });
  assert.ok(huge.length < MAX_SHARED_REQUEST_BYTES);
  assert.ok(sharedBodyBytes(huge) > MAX_SHARED_REQUEST_BYTES);
  assert.equal(sharedBodyBytes('a'.repeat(MAX_SHARED_REQUEST_BYTES)), MAX_SHARED_REQUEST_BYTES);
  assert.equal(sharedBodyBytes('a'.repeat(MAX_SHARED_REQUEST_BYTES) + 'é'), MAX_SHARED_REQUEST_BYTES + 2);
  assert.equal(sharedSizeError().status, 413);
});
