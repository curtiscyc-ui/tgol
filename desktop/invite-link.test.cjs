'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { parseInviteLink, inviteFromArguments } = require('./invite-link.cjs');

const code = 'Ab9_'.repeat(10) + 'xy-';
const origin = 'https://join.example.com';
const value = { code, serverUrl: origin };
const link = url => 'tgol-join://join#url=' + encodeURIComponent(url);
test('reads only invite data and supports the canonical fragment only', () => {
  assert.deepEqual(parseInviteLink(link(origin + '/#invite=' + code)), value);
  assert.deepEqual(inviteFromArguments(['app', 'wrong', link(origin + '/#invite=' + code), '--flag']), value);
  assert.equal(inviteFromArguments(['app', '--flag']), null);
});
test('rejects invalid or ambiguous handoffs without returning a destination or an invite code', () => {
  for (const invalid of [
    'tgol://app/index.html',
    'tgol-join://opening#url=' + encodeURIComponent(origin),
    'tgol-join://join#url=%bad',
    link('http://join.example.com/#invite=' + code),
    link('https://user:password@join.example.com/#invite=' + code),
    link('https://join.example.com/private#invite=' + code),
    link(origin + '/?invite=' + code),
    link(origin + '/?invite=' + code + '#invite=' + code),
    link(origin + '/#invite=' + code + '&extra=1'),
    link(origin + '/?invite=' + code + '&invite=' + code),
    link(origin + '/#invite=' + code + '='),
    link(origin + '/#invite=' + code.slice(1)),
    link(origin + '/#invite=' + code + '\n'),
    link(origin + '/#invite=' + code.repeat(100)),
  ])
    assert.equal(parseInviteLink(invalid), null);
});
