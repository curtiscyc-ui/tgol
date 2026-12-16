export const MAX_SHARED_REQUEST_BYTES = 1024 * 1024;

export function sharedBodyBytes(body) {
  return new TextEncoder().encode(body).byteLength;
}

export function sharedSizeError() {
  return Object.assign(new Error('This project is too large for one sync. Split it into smaller projects or shorten long descriptions and comments.'), {
    status: 413,
  });
}
