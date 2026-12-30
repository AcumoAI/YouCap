import type { HlsSegmentEntry } from '@youcap/shared';

const SESSIONS_DIR = 'youcap-sessions';

export interface OpfsSessionManifest {
  videoId: string;
  title: string;
  createdAt: string;
  width: number;
  height: number;
  hasInitSegment: boolean;
  uploadedInit: boolean;
  segments: Array<HlsSegmentEntry & { uploaded: boolean }>;
}

async function getSessionsRoot(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(SESSIONS_DIR, { create: true });
}

export class OpfsSessionStore {
  private manifestWriteQueue: Promise<void> = Promise.resolve();

  private constructor(
    public readonly videoId: string,
    private readonly dirHandle: FileSystemDirectoryHandle
  ) {}

  static async create(videoId: string, meta: Omit<OpfsSessionManifest, 'videoId' | 'hasInitSegment' | 'uploadedInit' | 'segments'>): Promise<OpfsSessionStore> {
    const sessionsRoot = await getSessionsRoot();
    const dir = await sessionsRoot.getDirectoryHandle(videoId, { create: true });
    const store = new OpfsSessionStore(videoId, dir);
    await store.writeManifest({
      videoId,
      ...meta,
      hasInitSegment: false,
      uploadedInit: false,
      segments: [],
    });
    return store;
  }

  static async open(videoId: string): Promise<OpfsSessionStore> {
    const sessionsRoot = await getSessionsRoot();
    const dir = await sessionsRoot.getDirectoryHandle(videoId, { create: false });
    return new OpfsSessionStore(videoId, dir);
  }

  static async listRecoverableSessions(): Promise<OpfsSessionManifest[]> {
    const sessionsRoot = await getSessionsRoot();
    const results: OpfsSessionManifest[] = [];
    // @ts-expect-error Async iterator on FileSystemDirectoryHandle is supported in Chrome
    for await (const [name, handle] of sessionsRoot.entries()) {
      if (handle.kind !== 'directory') continue;
      try {
        const store = new OpfsSessionStore(name, handle as FileSystemDirectoryHandle);
        const manifest = await store.readManifest();
        if (manifest && (manifest.hasInitSegment || manifest.segments.length > 0)) {
          results.push(manifest);
        }
      } catch {
        // Ignore corrupted session directories
      }
    }
    return results.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  static async removeSession(videoId: string): Promise<void> {
    const sessionsRoot = await getSessionsRoot();
    await sessionsRoot.removeEntry(videoId, { recursive: true }).catch(() => {});
  }

  async writeFile(filename: string, bytes: Uint8Array): Promise<void> {
    const fileHandle = await this.dirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(new Uint8Array(bytes));
      await writable.close();
    } catch (err) {
      await writable.abort().catch(() => {});
      throw err;
    }
  }

  async readFile(filename: string): Promise<Uint8Array> {
    const fileHandle = await this.dirHandle.getFileHandle(filename, { create: false });
    const file = await fileHandle.getFile();
    return new Uint8Array(await file.arrayBuffer());
  }

  async deleteFile(filename: string): Promise<void> {
    await this.dirHandle.removeEntry(filename).catch(() => {});
  }

  writeManifest(manifest: OpfsSessionManifest): Promise<void> {
    // Snapshot immediately and serialize writes to session.json so concurrent
    // recording + upload updates never race on Chromium OPFS swap files.
    const encoded = new TextEncoder().encode(JSON.stringify(manifest));
    const run = this.manifestWriteQueue
      .catch(() => {})
      .then(() => this.writeFile('session.json', encoded));
    this.manifestWriteQueue = run;
    return run;
  }

  async readManifest(): Promise<OpfsSessionManifest | null> {
    try {
      const bytes = await this.readFile('session.json');
      return JSON.parse(new TextDecoder().decode(bytes)) as OpfsSessionManifest;
    } catch {
      return null;
    }
  }
}
