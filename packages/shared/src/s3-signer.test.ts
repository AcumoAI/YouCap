import test from 'node:test';
import assert from 'node:assert/strict';
import { signS3Request, buildHlsPlaylist, buildObjectKey, buildPublicObjectUrl } from './index.js';

test('signS3Request produces deterministic AWS4-HMAC-SHA256 signature', async () => {
  const signed = await signS3Request(
    {
      provider: 'r2',
      endpoint: 'https://1234567890abcdef.r2.cloudflarestorage.com',
      region: 'auto',
      bucket: 'my-videos',
      accessKeyId: 'AKIAEXAMPLE',
      secretAccessKey: 'SECRETEXAMPLE',
      publicBaseUrl: 'https://pub-demo.r2.dev',
    },
    {
      method: 'PUT',
      key: 'openreel/test/init.mp4',
      body: new Uint8Array([1, 2, 3, 4]),
      contentType: 'video/mp4',
      now: new Date('2026-12-26T00:00:00.000Z'),
    }
  );

  assert.equal(
    signed.url,
    'https://1234567890abcdef.r2.cloudflarestorage.com/my-videos/openreel/test/init.mp4'
  );
  assert.match(
    signed.headers.Authorization!,
    /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/20261226\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/
  );
  assert.equal(signed.headers['x-amz-date'], '20261226T000000Z');
});

test('buildHlsPlaylist generates valid CMAF v7 VOD manifest', () => {
  const manifest = buildHlsPlaylist({
    initSegmentFilename: 'init.mp4',
    segments: [
      { filename: 'seg-00000.m4s', durationSec: 4.0 },
      { filename: 'seg-00001.m4s', durationSec: 3.512 },
    ],
    ended: true,
  });

  assert.ok(manifest.includes('#EXT-X-VERSION:7'));
  assert.ok(manifest.includes('#EXT-X-MAP:URI="init.mp4"'));
  assert.ok(manifest.includes('#EXTINF:4.000,\nseg-00000.m4s'));
  assert.ok(manifest.includes('#EXT-X-ENDLIST'));
});

test('key and public URL helpers normalize slashes', () => {
  const cfg = {
    provider: 'r2' as const,
    endpoint: 'https://acc.r2.cloudflarestorage.com/',
    region: 'auto',
    bucket: 'clips',
    accessKeyId: 'a',
    secretAccessKey: 'b',
    publicBaseUrl: 'https://cdn.example.com/',
    keyPrefix: '/recordings/',
  };
  const key = buildObjectKey(cfg, '/vid1/index.m3u8');
  assert.equal(key, 'recordings/vid1/index.m3u8');
  assert.equal(buildPublicObjectUrl(cfg, key), 'https://cdn.example.com/recordings/vid1/index.m3u8');
});
