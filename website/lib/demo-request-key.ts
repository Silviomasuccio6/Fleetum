// This key only deduplicates retries of one contact request. It is never a
// visitor identifier, a session credential or a value stored across pages.
export function createDemoRequestKey(): string {
  try {
    return globalThis.crypto.randomUUID();
  } catch {
    // When Web Crypto is blocked, the browser can still issue a unique
    // object URL. Keep just its opaque ID and immediately release the URL.
    const url = URL.createObjectURL(new Blob());
    URL.revokeObjectURL(url);
    return url.slice(url.lastIndexOf("/") + 1);
  }
}
