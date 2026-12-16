export const validInviteCode = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

export function takeWebInvite(href, replace) {
  const url = new URL(href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const primary = fragment.getAll('invite');
  const compatibility = url.searchParams.getAll('invite');
  if (!primary.length && !compatibility.length) return null;
  url.searchParams.delete('invite');
  if (primary.length) url.hash = '';
  replace(url.pathname + url.search + url.hash);
  // Never redeem a query token: requests containing it may have reached access logs.
  const code = !url.username && !url.password && !compatibility.length && primary.length === 1 && validInviteCode(primary[0]) ? primary[0] : '';
  return { code, base: url.origin };
}

export function desktopJoinUrl(base, code) {
  if (!validInviteCode(code)) return '';
  try {
    const origin = new URL(base);
    if (origin.protocol !== 'https:' || base !== origin.origin) return '';
    return 'tgol-join://join#url=' + encodeURIComponent(origin.origin + '/#invite=' + code);
  } catch {
    return '';
  }
}
