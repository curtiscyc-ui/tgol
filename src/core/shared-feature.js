// Personal beta ships without sharing. Only a deliberate build configuration opts in.
export function sharingServiceOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.hostname === 'gr8r.invalid')
      return '';
    return url.origin;
  } catch {
    return '';
  }
}

export const SHARING_SERVICE_ORIGIN = sharingServiceOrigin(import.meta.env?.VITE_TGOL_SHARED_SERVICE_URL);
export const SHARING_ENABLED = Boolean(SHARING_SERVICE_ORIGIN) || import.meta.env?.VITE_TGOL_ENABLE_SHARING === 'true';
