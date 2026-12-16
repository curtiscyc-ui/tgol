import assert from 'node:assert/strict';
import test from 'node:test';
import { desktopJoinUrl, takeWebInvite } from '../src/core/shared-invite-link.js';

const code = 'test_' + 'A'.repeat(38);
const base = 'https://sharing.example.test';

test('a fragment invite is captured only after its credential is removed from the URL', () => {
  const replaced = [];
  const value = takeWebInvite(base + '/?ref=navigation#invite=' + code, path => replaced.push(path));
  assert.deepEqual(replaced, ['/?ref=navigation']);
  assert.deepEqual(value, { base, code });
  assert.throws(
    () =>
      takeWebInvite(base + '/#invite=' + code, () => {
        throw Error('history rejected');
      }),
    /history rejected/,
  );
});

test('query tokens and malformed fragment links are scrubbed but never accepted', () => {
  for (const suffix of ['/?invite=' + code, '/#invite=bad', '/#invite=' + code + '&invite=' + code]) {
    const replaced = [];
    assert.deepEqual(
      takeWebInvite(base + suffix, path => replaced.push(path)),
      { base, code: '' },
    );
    assert.deepEqual(replaced, ['/']);
  }
  assert.equal(
    takeWebInvite(base + '/#home', () => assert.fail('ordinary navigation should not be changed')),
    null,
  );
});

test('desktop handoff keeps the canonical HTTPS fragment and refuses non-origin values', () => {
  assert.equal(desktopJoinUrl(base, code), 'tgol-join://join#url=' + encodeURIComponent(base + '/#invite=' + code));
  for (const origin of ['http://localhost', base + '/', base + '/other', base + '/?next=1', 'https://someone@sharing.example.test']) {
    assert.equal(desktopJoinUrl(origin, code), '');
  }
});
