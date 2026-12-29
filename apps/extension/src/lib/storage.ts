import {
  S3Client,
  buildObjectKey,
  normalizeBaseUrl,
  type ExtensionSettings,
  type S3StorageConfig,
  type VideoMeta,
  type WatchServiceConfig,
} from '@youcap/shared';

const SETTINGS_KEY = 'youcap_settings_v1';
const LEGACY_SETTINGS_KEY = 'openreel_settings_v1';
const LIBRARY_CACHE_KEY = 'youcap_library_cache_v1';

export const DEFAULT_WATCH_BASE_URL =
  (import.meta.env.VITE_WATCH_BASE_URL as string | undefined)?.trim() ||
  'https://youcap.acumo.workers.dev';

const LEGACY_WATCH_BASE_URLS = new Set([
  'https://youcap-watch.jsigamony2003.workers.dev',
  'https://youcap-watch.youcap-watch-worker.workers.dev',
  'https://youcap.acumoai.workers.dev',
]);

export const DEFAULT_SETTINGS: ExtensionSettings = {
  storage: null,
  watchService: {
    baseUrl: DEFAULT_WATCH_BASE_URL,
    enabled: true,
  },
  defaultQuality: '1080p',
  defaultFps: 30,
  webcamCorner: 'bottom-left',
  webcamSizePct: 18,
};

export async function loadSettings(): Promise<ExtensionSettings> {
  const result = await chrome.storage.local.get([SETTINGS_KEY, LEGACY_SETTINGS_KEY]);
  let stored = result[SETTINGS_KEY] as Partial<ExtensionSettings> | undefined;
  if (!stored && result[LEGACY_SETTINGS_KEY]) {
    stored = result[LEGACY_SETTINGS_KEY] as Partial<ExtensionSettings>;
    await chrome.storage.local.set({ [SETTINGS_KEY]: stored });
  }
  if (!stored) return { ...DEFAULT_SETTINGS };
  const watchService = {
    ...DEFAULT_SETTINGS.watchService,
    ...(stored.watchService ?? {}),
  };
  if (LEGACY_WATCH_BASE_URLS.has(watchService.baseUrl)) {
    watchService.baseUrl = DEFAULT_WATCH_BASE_URL;
  }
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    watchService,
  };
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

export async function getCachedLibrary(): Promise<VideoMeta[]> {
  const result = await chrome.storage.local.get(LIBRARY_CACHE_KEY);
  const list = result[LIBRARY_CACHE_KEY];
  return Array.isArray(list) ? (list as VideoMeta[]) : [];
}

export async function setCachedLibrary(videos: VideoMeta[]): Promise<void> {
  await chrome.storage.local.set({ [LIBRARY_CACHE_KEY]: videos });
}

function indexKey(storage: S3StorageConfig): string {
  return buildObjectKey(storage, '_index.json');
}

function sortVideosDesc(videos: VideoMeta[]): VideoMeta[] {
  return [...videos].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * Reads the fast `_index.json` catalog from the user's R2/S3 bucket so library sync is O(1)
 * instead of scanning hundreds of `.m4s` segment objects. Automatically migrates legacy buckets
 * that don't have `_index.json` yet, and updates the local browser cache for instant Popup loads.
 */
export async function listBucketVideos(
  storage: S3StorageConfig,
  options?: { forceRebuild?: boolean }
): Promise<VideoMeta[]> {
  const client = new S3Client(storage);

  if (!options?.forceRebuild) {
    try {
      const raw = await client.getObjectText(indexKey(storage));
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const sorted = sortVideosDesc(parsed as VideoMeta[]);
        await setCachedLibrary(sorted);
        return sorted;
      }
    } catch {
      // Index doesn't exist yet — fall through and build from existing meta.json files
    }
  }

  const prefix = buildObjectKey(storage, '');
  const objects = await client.listObjects(prefix, 1000);
  const metaObjects = objects
    .filter((obj) => obj.key.endsWith('/meta.json'))
    .sort((a, b) => (a.lastModified < b.lastModified ? 1 : -1))
    .slice(0, 100);

  const metas = await Promise.all(
    metaObjects.map(async (obj) => {
      try {
        const raw = await client.getObjectText(obj.key);
        return JSON.parse(raw) as VideoMeta;
      } catch {
        return null;
      }
    })
  );

  const videos = sortVideosDesc(metas.filter((m): m is VideoMeta => m !== null));
  await setCachedLibrary(videos);

  // Persist _index.json back to R2 so future loads are instant
  await client
    .putObject(indexKey(storage), JSON.stringify(videos, null, 2), 'application/json', 'no-cache')
    .catch(() => {});

  return videos;
}

export async function upsertVideoInIndex(storage: S3StorageConfig, meta: VideoMeta): Promise<VideoMeta[]> {
  const client = new S3Client(storage);
  let current: VideoMeta[] = [];
  try {
    const raw = await client.getObjectText(indexKey(storage));
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) current = parsed as VideoMeta[];
  } catch {
    current = await getCachedLibrary();
  }

  const next = sortVideosDesc([meta, ...current.filter((v) => v.videoId !== meta.videoId)]);
  await setCachedLibrary(next);
  await client
    .putObject(indexKey(storage), JSON.stringify(next, null, 2), 'application/json', 'no-cache')
    .catch(() => {});
  return next;
}

export async function renameVideo(
  storage: S3StorageConfig,
  watchService: WatchServiceConfig,
  video: VideoMeta,
  newTitle: string
): Promise<VideoMeta> {
  const cleanTitle = newTitle.trim().slice(0, 140);
  if (!cleanTitle) throw new Error('Title cannot be empty');

  const updated: VideoMeta = { ...video, title: cleanTitle };
  const client = new S3Client(storage);

  // 1. Update per-video meta.json in R2
  await client.putObject(
    buildObjectKey(storage, `${video.videoId}/meta.json`),
    JSON.stringify(updated, null, 2),
    'application/json',
    'no-cache'
  );

  // 2. Update _index.json + local cache
  await upsertVideoInIndex(storage, updated);

  // 3. Sync title to Watch Service D1 if short link exists
  if (watchService.enabled && watchService.baseUrl.trim() && video.shortId && video.manageSecret) {
    const apiBase = normalizeBaseUrl(watchService.baseUrl);
    await fetch(`${apiBase}/api/videos/${encodeURIComponent(video.shortId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${video.manageSecret}`,
      },
      body: JSON.stringify({ title: cleanTitle }),
    }).catch(() => {});
  }

  return updated;
}

export async function deleteVideo(
  storage: S3StorageConfig,
  watchService: WatchServiceConfig,
  video: VideoMeta
): Promise<VideoMeta[]> {
  const client = new S3Client(storage);

  // 1. Delete all objects inside <prefix>/<videoId>/ from R2
  const folderPrefix = buildObjectKey(storage, `${video.videoId}/`);
  const objects = await client.listObjects(folderPrefix, 1000);
  await Promise.all(objects.map((obj) => client.deleteObject(obj.key).catch(() => {})));

  // 2. Remove short link from Watch Service D1
  if (watchService.enabled && watchService.baseUrl.trim() && video.shortId && video.manageSecret) {
    const apiBase = normalizeBaseUrl(watchService.baseUrl);
    await fetch(`${apiBase}/api/videos/${encodeURIComponent(video.shortId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${video.manageSecret}`,
      },
    }).catch(() => {});
  }

  // 3. Remove from _index.json + local cache
  let current = await getCachedLibrary();
  try {
    const raw = await client.getObjectText(indexKey(storage));
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) current = parsed as VideoMeta[];
  } catch {
    // Use cached list
  }

  const next = current.filter((v) => v.videoId !== video.videoId);
  await setCachedLibrary(next);
  await client
    .putObject(indexKey(storage), JSON.stringify(next, null, 2), 'application/json', 'no-cache')
    .catch(() => {});
  return next;
}

export async function deleteVideoFolderPrefix(
  storage: S3StorageConfig,
  videoId: string
): Promise<void> {
  const client = new S3Client(storage);
  const folderPrefix = buildObjectKey(storage, `${videoId}/`);
  const objects = await client.listObjects(folderPrefix, 1000).catch(() => []);
  await Promise.all(objects.map((obj) => client.deleteObject(obj.key).catch(() => {})));
}

export interface ConnectionCheckStep {
  name: string;
  ok: boolean;
  detail: string;
}

function formatFriendlyS3Error(rawMessage: string, bucket: string): string {
  if (/AccessDenied/i.test(rawMessage)) {
    return `Access Denied (403) — Check that your R2 API token has "Object Read & Write" permission and is scoped to bucket "${bucket}", and that you pasted the S3 Access Key ID + Secret Access Key (not the top Cloudflare token value).`;
  }
  if (/SignatureDoesNotMatch/i.test(rawMessage)) {
    return `Signature mismatch (403) — Double-check your Secret Access Key and Region (use "auto" for Cloudflare R2).`;
  }
  if (/NoSuchBucket/i.test(rawMessage)) {
    return `Bucket "${bucket}" not found (404) — Check for typos in Bucket Name or S3 Endpoint Account ID.`;
  }
  if (/RequestTimeTooSkewed/i.test(rawMessage)) {
    return `System clock skew (403) — Sync your OS date/time automatically and retry.`;
  }
  if (/Failed to fetch/i.test(rawMessage)) {
    return `Network or CORS blocked — Verify S3 Endpoint URL spelling (https://<ACCOUNT_ID>.r2.cloudflarestorage.com) and your bucket's CORS policy.`;
  }
  return rawMessage;
}

/**
 * Runs a real end-to-end R2/S3 diagnostic check:
 * 1. Signed PUT probe object (verifies credentials + bucket scope)
 * 2. Signed GET probe object (verifies private library sync)
 * 3. Public URL fetch (verifies Public Development URL / Custom Domain + CORS GET)
 * 4. Signed DELETE cleanup (verifies delete permission)
 */
export async function testStorageConnection(
  storage: S3StorageConfig
): Promise<ConnectionCheckStep[]> {
  const client = new S3Client(storage);
  const probeKey = buildObjectKey(storage, `_healthcheck/${Date.now()}.txt`);
  const probeBody = `youcap-ok-${crypto.randomUUID()}`;
  const steps: ConnectionCheckStep[] = [];

  let publicUrl = '';
  try {
    publicUrl = await client.putObject(probeKey, probeBody, 'text/plain', 'no-store');
    steps.push({ name: 'Signed PUT (Upload & Credentials)', ok: true, detail: `Uploaded ${probeKey}` });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    steps.push({
      name: 'Signed PUT (Upload & Credentials)',
      ok: false,
      detail: formatFriendlyS3Error(raw, storage.bucket),
    });
    return steps;
  }

  try {
    const readBack = await client.getObjectText(probeKey);
    const matches = readBack === probeBody;
    steps.push({
      name: 'Signed GET (Library Sync)',
      ok: matches,
      detail: matches ? 'Verified signed read' : 'Content mismatch on read-back',
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    steps.push({
      name: 'Signed GET (Library Sync)',
      ok: false,
      detail: formatFriendlyS3Error(raw, storage.bucket),
    });
  }

  try {
    const publicRes = await fetch(publicUrl, { cache: 'no-store' });
    const text = publicRes.ok ? await publicRes.text() : '';
    const ok = publicRes.ok && text === probeBody;
    steps.push({
      name: 'Public URL Read (Watch Page Playback)',
      ok,
      detail: ok
        ? `Publicly reachable at ${publicUrl}`
        : `HTTP ${publicRes.status} from ${publicUrl} — enable "Public Development URL" (or Custom Domain) & save the CORS policy in R2 Settings.`,
    });
  } catch (err) {
    steps.push({
      name: 'Public URL Read (Watch Page Playback)',
      ok: false,
      detail: `Could not reach ${publicUrl} — enable Public Development URL & CORS GET on your bucket. (${err instanceof Error ? err.message : String(err)})`,
    });
  }

  try {
    await client.deleteObject(probeKey);
    steps.push({ name: 'Signed DELETE (Cleanup)', ok: true, detail: 'Probe object deleted cleanly' });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    steps.push({
      name: 'Signed DELETE (Cleanup)',
      ok: false,
      detail: formatFriendlyS3Error(raw, storage.bucket),
    });
  }

  return steps;
}
