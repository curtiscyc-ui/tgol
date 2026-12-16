import assert from 'node:assert/strict';
import test from 'node:test';
import { SHARING_ENABLED, SHARING_SERVICE_ORIGIN, sharingServiceOrigin } from '../src/core/shared-feature.js';

test('the personal beta has no automatic sharing service', () => {
  assert.equal(SHARING_ENABLED, false);
  assert.equal(SHARING_SERVICE_ORIGIN, '');
});

test('only a trusted HTTPS origin is enough to opt in with a bundled service', () => {
  assert.equal(sharingServiceOrigin(' https://fixture.example.test/ '), 'https://fixture.example.test');
  for (const rejected of [
    'http://localhost:4317',
    'https://gr8r.invalid',
    'not a URL',
    'https://fixture.example.test/share',
    'https://fixture.example.test/?x=1',
    'https://fixture.example.test/#invite=x',
    'https://user:secret@fixture.example.test',
  ]) {
    assert.equal(sharingServiceOrigin(rejected), '');
  }
});
