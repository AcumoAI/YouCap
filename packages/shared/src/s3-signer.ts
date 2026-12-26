import type { S3StorageConfig } from './types.js';

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hash = await crypto.subtle.digest('SHA-256', copy.buffer);
  return toHex(hash);
}

async function hmacSha256(key: Uint8Array, message: string): Promise<Uint8Array> {
  const keyCopy = new Uint8Array(key.byteLength);
  keyCopy.set(key);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyCopy.buffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message));
  return new Uint8Array(sig);
}

async function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string
): Promise<Uint8Array> {
  const kDate = await hmacSha256(encoder.encode(`AWS4${secretAccessKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function canonicalizePath(pathname: string): string {
  return pathname
    .split('/')
    .map((segment) => encodeRfc3986(decodeURIComponent(segment)))
    .join('/');
}

function canonicalizeQuery(url: URL): string {
  const entries = Array.from(url.searchParams.entries()).sort(([aK, aV], [bK, bV]) => {
    if (aK === bK) return aV < bV ? -1 : aV > bV ? 1 : 0;
    return aK < bK ? -1 : 1;
  });
  return entries.map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`).join('&');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export interface SignedRequestOptions {
  method: 'GET' | 'PUT' | 'DELETE' | 'HEAD';
  key?: string;
  query?: Record<string, string>;
  body?: Uint8Array | string;
  contentType?: string;
  cacheControl?: string;
  now?: Date;
}

export interface S3ObjectSummary {
  key: string;
  lastModified: string;
  size: number;
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function buildObjectKey(config: S3StorageConfig, relativePath: string): string {
  const prefix = (config.keyPrefix ?? 'openreel').replace(/^\/+|\/+$/g, '');
  const cleanRel = relativePath.replace(/^\/+/, '');
  return prefix ? `${prefix}/${cleanRel}` : cleanRel;
}

export function buildPublicObjectUrl(config: S3StorageConfig, key: string): string {
  const base = normalizeBaseUrl(config.publicBaseUrl);
  const cleanKey = key.replace(/^\/+/, '');
  return `${base}/${cleanKey}`;
}

export async function signS3Request(
  config: S3StorageConfig,
  options: SignedRequestOptions
): Promise<{ url: string; headers: Record<string, string> }> {
  let endpoint = normalizeBaseUrl(config.endpoint);
  const bucketSuffix = `/${config.bucket.trim()}`;
  if (endpoint.endsWith(bucketSuffix)) {
    endpoint = endpoint.slice(0, -bucketSuffix.length);
  }
  const keyPath = options.key ? `/${options.key.replace(/^\/+/, '')}` : '';
  const url = new URL(`${endpoint}/${encodeURIComponent(config.bucket.trim())}${keyPath}`);

  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      url.searchParams.set(k, v);
    }
  }

  const now = options.now ?? new Date();
  const { amzDate, dateStamp } = formatAmzDate(now);
  const region = config.region.trim() || 'auto';
  const service = 's3';

  const bodyBytes =
    options.body === undefined
      ? new Uint8Array(0)
      : typeof options.body === 'string'
        ? encoder.encode(options.body)
        : options.body;

  const payloadHash = await sha256Hex(bodyBytes);

  const headersToSign: Record<string, string> = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };

  if (options.contentType) {
    headersToSign['content-type'] = options.contentType;
  }
  if (options.cacheControl) {
    headersToSign['cache-control'] = options.cacheControl;
  }

  const sortedHeaderKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${headersToSign[k]!.trim().replace(/\s+/g, ' ')}\n`)
    .join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    options.method,
    canonicalizePath(url.pathname),
    canonicalizeQuery(url),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = await deriveSigningKey(config.secretAccessKey, dateStamp, region, service);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const outHeaders: Record<string, string> = {
    Authorization: authorization,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (options.contentType) outHeaders['Content-Type'] = options.contentType;
  if (options.cacheControl) outHeaders['Cache-Control'] = options.cacheControl;

  return { url: url.toString(), headers: outHeaders };
}

export class S3Client {
  constructor(private readonly config: S3StorageConfig) {}

  async putObject(
    key: string,
    body: Uint8Array | string,
    contentType: string,
    cacheControl?: string
  ): Promise<string> {
    const { url, headers } = await signS3Request(this.config, {
      method: 'PUT',
      key,
      body,
      contentType,
      cacheControl,
    });

    const requestBody =
      typeof body === 'string' ? body : new Blob([new Uint8Array(body)], { type: contentType });

    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: requestBody,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`S3 PUT ${key} failed (${res.status}): ${errText.slice(0, 300)}`);
    }

    return buildPublicObjectUrl(this.config, key);
  }

  async getObjectText(key: string): Promise<string> {
    const { url, headers } = await signS3Request(this.config, {
      method: 'GET',
      key,
    });

    const res = await fetch(url, { method: 'GET', headers });
    if (!res.ok) {
      throw new Error(`S3 GET ${key} failed (${res.status})`);
    }
    return res.text();
  }

  async deleteObject(key: string): Promise<void> {
    const { url, headers } = await signS3Request(this.config, {
      method: 'DELETE',
      key,
    });

    const res = await fetch(url, { method: 'DELETE', headers });
    if (!res.ok && res.status !== 404) {
      const errText = await res.text().catch(() => '');
      throw new Error(`S3 DELETE ${key} failed (${res.status}): ${errText.slice(0, 300)}`);
    }
  }

  async listObjects(prefix: string, maxKeys = 200): Promise<S3ObjectSummary[]> {
    const { url, headers } = await signS3Request(this.config, {
      method: 'GET',
      query: {
        'list-type': '2',
        prefix,
        'max-keys': String(maxKeys),
      },
    });

    const res = await fetch(url, { method: 'GET', headers });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`S3 LIST failed (${res.status}): ${errText.slice(0, 300)}`);
    }

    const xml = await res.text();
    const results: S3ObjectSummary[] = [];
    const contentsRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
    let match: RegExpExecArray | null;
    while ((match = contentsRegex.exec(xml)) !== null) {
      const block = match[1] ?? '';
      const key = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1] ?? '';
      const lastModified = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block)?.[1] ?? '';
      const sizeStr = /<Size>(\d+)<\/Size>/.exec(block)?.[1] ?? '0';
      if (key) {
        results.push({
          key: decodeXmlEntities(key),
          lastModified,
          size: Number(sizeStr),
        });
      }
    }
    return results;
  }
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}
