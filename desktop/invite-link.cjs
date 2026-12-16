'use strict';

const { URL } = require('node:url');
const INVITE_SCHEME = 'tgol-join';
const deepLink = /^tgol-join:\/\/join\/?#url=([^&#]+)$/i;
const token = /^invite=([A-Za-z0-9_-]{43})$/;
const unsafeUrlCharacters = value => [...value].some(character => character.charCodeAt(0) <= 0x20 || character.charCodeAt(0) === 0x7f);

// This validates the handoff shape, not the origin's identity. The renderer must
// compare the origin with its configured service before it sends any credentials or code.
function parseInviteLink(raw) {
  if (typeof raw !== 'string' || raw.length > 2048 || unsafeUrlCharacters(raw)) return null;
  const match = deepLink.exec(raw);
  if (!match) return null;
  let target;
  try {
    const url = decodeURIComponent(match[1]);
    if (!/^https:\/\//i.test(url) || unsafeUrlCharacters(url) || url.includes('\\')) return null;
    target = new URL(url);
  } catch {
    return null;
  }
  if (target.protocol !== 'https:' || target.username || target.password || target.pathname !== '/' || target.search) return null;
  const code = token.exec(target.hash.slice(1))?.[1];
  return code ? { code, serverUrl: target.origin } : null;
}

function inviteFromArguments(argv) {
  for (let i = argv.length - 1; i >= 0; i--) {
    const invite = parseInviteLink(argv[i]);
    if (invite) return invite;
  }
  return null;
}

module.exports = { INVITE_SCHEME, parseInviteLink, inviteFromArguments };
