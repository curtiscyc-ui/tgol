import { URL, URLSearchParams } from 'node:url';

function httpsUrl(value, { originOnly = false } = {}) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invitation setup requires valid HTTPS URLs. See server/README.md.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (originOnly && url.pathname !== '/'))
    throw new Error('Invitation setup requires HTTPS URLs without credentials, query strings or fragments. See server/README.md.');
  return url;
}

export function validateInviteMail(config) {
  if (config == null) return null;
  if (typeof config.send !== 'function') throw new Error('Invitation setup requires a delivery transport. See server/README.md.');
  return { baseUrl: httpsUrl(config.baseUrl, { originOnly: true }).origin, send: message => config.send(message) };
}

// The service operator opts into one fixed destination. Client requests never choose the transport URL.
export function inviteMailFromEnv(env, fetchImpl = globalThis.fetch) {
  const { TGOL_INVITE_BASE_URL: baseUrl, TGOL_INVITE_WEBHOOK_URL: endpoint, TGOL_INVITE_WEBHOOK_TOKEN: token } = env;
  if ([baseUrl, endpoint, token].every(value => value === undefined)) return null;
  if (!baseUrl || !endpoint || !token || !/^[!-~]{16,512}$/.test(token))
    throw new Error('Configure the invitation app URL, delivery URL and bearer token together. See server/README.md.');
  const target = httpsUrl(endpoint);
  return validateInviteMail({
    baseUrl,
    async send(message) {
      const result = await fetchImpl(target, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(message),
        redirect: 'error',
        signal: globalThis.AbortSignal.timeout(7000),
      });
      await result.body?.cancel().catch(() => {});
      if (!result.ok) throw new Error('Invitation delivery provider rejected the request.');
    },
  });
}

export function inviteMessage(baseUrl, token, to, expiresAt) {
  const url = new URL(baseUrl);
  // A fragment is not in a request target, and a GET/link preview never consumes the invitation.
  url.hash = new URLSearchParams({ invite: token }).toString();
  return {
    to,
    url: url.href,
    expiresAt,
    subject: 'You’re invited to a TGOL project',
    text: [
      'Someone invited you to a project in The Game of Life.',
      'To join, open this link:',
      url.href,
      'This link can only be used once. It expires at ' + expiresAt + '.',
      'If you did not expect this invitation, you can ignore it.',
    ].join('\n\n'),
  };
}
