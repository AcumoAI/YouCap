import {
  S3Client,
  buildObjectKey,
  type ExtensionSettings,
  type S3StorageConfig,
  type VideoMeta,
} from '@youcap/shared';

const SETTINGS_KEY = 'youcap_settings_v1';
const LEGACY_SETTINGS_KEY = 'openreel_settings_v1';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  storage: null,
  watchService: {
    baseUrl: 'http://localhost:8787',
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
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    watchService: {
      ...DEFAULT_SETTINGS.watchService,
      ...(stored.watchService ?? {}),
    },
  };
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

/**
 * Uses the user's R2/S3 bucket as the zero-login source of truth for their video library.
 * Any browser with the same R2 credentials automatically sees all past recordings.
 */
export async function listBucketVideos(storage: S3StorageConfig): Promise<VideoMeta[]> {
  const client = new S3Client(storage);
  const prefix = buildObjectKey(storage, '');
  const objects = await client.listObjects(prefix, 500);

  const metaObjects = objects
    .filter((obj) => obj.key.endsWith('/meta.json'))
    .sort((a, b) => (a.lastModified < b.lastModified ? 1 : -1))
    .slice(0, 30);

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

  return metas.filter((m): m is VideoMeta => m !== null);
}

export interface ConnectionCheckStep {
  name: string;
  ok: boolean;
  detail: string;
}

/**
 * Runs a real end-to-end R2/S3 diagnostic check:
 * 1. Signed PUT probe object (verifies credentials + CORS PUT)
 * 2. Signed GET probe object (verifies private read)
 * 3. Public URL fetch (verifies public bucket / custom domain + CORS GET for hls.js)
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
    steps.push({ name: 'Signed PUT (Upload & CORS)', ok: true, detail: `Uploaded ${probeKey}` });
  } catch (err) {
    steps.push({
      name: 'Signed PUT (Upload & CORS)',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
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
    steps.push({
      name: 'Signed GET (Library Sync)',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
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
        : `HTTP ${publicRes.status} from ${publicUrl} — check Public Access / Custom Domain & CORS GET`,
    });
  } catch (err) {
    steps.push({
      name: 'Public URL Read (Watch Page Playback)',
      ok: false,
      detail: `Failed fetching ${publicUrl}: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  try {
    await client.deleteObject(probeKey);
    steps.push({ name: 'Signed DELETE (Cleanup)', ok: true, detail: 'Probe object deleted cleanly' });
  } catch (err) {
    steps.push({
      name: 'Signed DELETE (Cleanup)',
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  return steps;
}
