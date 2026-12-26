const encoder = new TextEncoder();
const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function generateShortId(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += BASE62[bytes[i]! % BASE62.length];
  }
  return out;
}

export function generateManageSecret(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export async function hashSecret(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  return toHex(new Uint8Array(digest));
}

export async function verifySecretHash(providedSecret: string, storedHexHash: string): Promise<boolean> {
  const providedHash = await hashSecret(providedSecret);
  const a = encoder.encode(providedHash);
  const b = encoder.encode(storedHexHash);
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
}

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Validates that a supplied asset URL is public HTTPS and does not target
 * localhost, link-local metadata endpoints, or private RFC1918 IP ranges.
 */
export function validatePublicHttpsUrl(raw: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();

  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '::1' ||
    host.startsWith('[') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^0\./.test(host)
  ) {
    return null;
  }

  return parsed;
}

/**
 * Reads at most the first 256 bytes of a manifest URL to verify it is a genuine HLS playlist (#EXTM3U)
 * without buffering unbounded response bodies in Worker memory.
 */
export async function verifyHlsManifestUrl(url: URL): Promise<boolean> {
  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: { Range: 'bytes=0-255' },
    });
    if (!res.ok || !res.body) return false;

    const reader = res.body.getReader();
    const { value } = await reader.read();
    await reader.cancel();
    if (!value) return false;

    const prefix = new TextDecoder().decode(value.slice(0, 64)).trimStart();
    return prefix.startsWith('#EXTM3U');
  } catch {
    return false;
  }
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
