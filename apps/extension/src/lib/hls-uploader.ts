import {
  S3Client,
  buildHlsPlaylist,
  buildObjectKey,
  buildPublicObjectUrl,
  normalizeBaseUrl,
  type CreateShortLinkResponse,
  type S3StorageConfig,
  type VideoMeta,
  type WatchServiceConfig,
} from '@youcap/shared';
import { OpfsSessionStore, type OpfsSessionManifest } from './opfs';
import { deleteVideoFolderPrefix, upsertVideoInIndex } from './storage';

export interface UploadTelemetry {
  segmentsCreated: number;
  segmentsUploaded: number;
  inFlight: number;
  bytesUploaded: number;
  lastError: string | null;
}

interface QueuedUploadTask {
  filename: string;
  contentType: string;
  cacheControl: string;
  isInit?: boolean;
  segmentIndex?: number;
}

const LIVE_PLAYLIST_MIN_INTERVAL_MS = 1500;
const FINAL_PLAYLIST_COOLDOWN_MS = 1200;
const MAX_MISSING_FILE_RETRIES = 3;

function isNotFoundError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'NotFoundError'
  );
}

export class LiveHlsUploader {
  private readonly s3: S3Client;
  private readonly queue: QueuedUploadTask[] = [];
  private enqueueChain: Promise<void> = Promise.resolve();
  private running = false;
  private finalizing = false;
  private finalized = false;
  private cancelled = false;
  private lastLivePlaylistPutMs = 0;
  private livePlaylistPromise: Promise<void> | null = null;
  private drainResolvers: Array<() => void> = [];
  private manifest!: OpfsSessionManifest;
  private telemetry: UploadTelemetry = {
    segmentsCreated: 0,
    segmentsUploaded: 0,
    inFlight: 0,
    bytesUploaded: 0,
    lastError: null,
  };

  constructor(
    private readonly storage: S3StorageConfig,
    private readonly watchService: WatchServiceConfig,
    private readonly opfs: OpfsSessionStore,
    private readonly onTelemetry?: (telemetry: UploadTelemetry) => void
  ) {
    this.s3 = new S3Client(storage);
  }

  async init(manifest: OpfsSessionManifest): Promise<void> {
    this.manifest = manifest;
    this.telemetry.segmentsCreated = manifest.segments.length;
    this.telemetry.segmentsUploaded = manifest.segments.filter((s) => s.uploaded).length;
    this.emitTelemetry();
  }

  private emitTelemetry(): void {
    this.onTelemetry?.({ ...this.telemetry });
  }

  private objectKey(filename: string): string {
    return buildObjectKey(this.storage, `${this.opfs.videoId}/${filename}`);
  }

  enqueueInitSegment(bytes: Uint8Array): Promise<void> {
    const op = this.enqueueChain
      .catch(() => {})
      .then(async () => {
        if (this.cancelled) return;
        await this.opfs.writeFile('init.mp4', bytes);
        this.manifest.hasInitSegment = true;
        await this.opfs.writeManifest(this.manifest);

        this.queue.push({
          filename: 'init.mp4',
          contentType: 'video/mp4',
          cacheControl: 'public, max-age=31536000, immutable',
          isInit: true,
        });
        this.kickWorker();
      });
    this.enqueueChain = op;
    return op;
  }

  enqueueMediaSegment(index: number, bytes: Uint8Array, durationSec: number): Promise<void> {
    const filename = `seg-${String(index).padStart(5, '0')}.m4s`;
    const op = this.enqueueChain
      .catch(() => {})
      .then(async () => {
        if (this.cancelled) return;
        await this.opfs.writeFile(filename, bytes);

        const segmentIndex =
          this.manifest.segments.push({ filename, durationSec, uploaded: false }) - 1;
        await this.opfs.writeManifest(this.manifest);

        this.telemetry.segmentsCreated = this.manifest.segments.length;
        this.emitTelemetry();

        this.queue.push({
          filename,
          contentType: 'video/iso.segment',
          cacheControl: 'public, max-age=31536000, immutable',
          segmentIndex,
        });
        this.kickWorker();
      });
    this.enqueueChain = op;
    return op;
  }

  /**
   * Re-enqueues any unuploaded segments from an interrupted OPFS session.
   */
  enqueuePendingFromManifest(): void {
    if (this.manifest.hasInitSegment && !this.manifest.uploadedInit) {
      this.queue.push({
        filename: 'init.mp4',
        contentType: 'video/mp4',
        cacheControl: 'public, max-age=31536000, immutable',
        isInit: true,
      });
    }
    this.manifest.segments.forEach((seg, idx) => {
      if (!seg.uploaded) {
        this.queue.push({
          filename: seg.filename,
          contentType: 'video/iso.segment',
          cacheControl: 'public, max-age=31536000, immutable',
          segmentIndex: idx,
        });
      }
    });
    this.kickWorker();
  }

  private kickWorker(): void {
    if (this.running) return;
    this.running = true;
    void this.processQueue();
  }

  private async processQueue(): Promise<void> {
    while (this.queue.length > 0 && !this.cancelled) {
      const task = this.queue.shift()!;
      this.telemetry.inFlight = 1;
      this.emitTelemetry();

      await this.uploadWithRetry(task);

      this.telemetry.inFlight = 0;
      this.emitTelemetry();

      // Best-effort live EVENT playlist publish:
      // - Kept strictly outside uploadWithRetry so a failed/throttled index.m3u8 PUT
      //   can never retry reading an already-deleted segment file.
      // - Skipped while catching up on a backlog or while finalizing, and throttled
      //   to avoid hitting Cloudflare R2's 1 write/sec per-key limit on index.m3u8.
      if (
        !this.cancelled &&
        !this.finalizing &&
        !this.finalized &&
        this.queue.length === 0 &&
        this.manifest.uploadedInit &&
        this.telemetry.segmentsUploaded > 0 &&
        Date.now() - this.lastLivePlaylistPutMs >= LIVE_PLAYLIST_MIN_INTERVAL_MS
      ) {
        await this.publishLivePlaylistBestEffort();
      }
    }

    this.running = false;
    const resolvers = this.drainResolvers.splice(0);
    resolvers.forEach((r) => r());
  }

  private isTaskAlreadyUploaded(task: QueuedUploadTask): boolean {
    if (task.isInit) return this.manifest.uploadedInit;
    if (task.segmentIndex !== undefined) {
      return Boolean(this.manifest.segments[task.segmentIndex]?.uploaded);
    }
    return false;
  }

  private async uploadWithRetry(task: QueuedUploadTask): Promise<void> {
    let attempt = 0;
    let missingFileAttempts = 0;
    let objectUploaded = this.isTaskAlreadyUploaded(task);

    while (!this.cancelled) {
      try {
        if (!objectUploaded) {
          let bytes: Uint8Array;
          try {
            bytes = await this.opfs.readFile(task.filename);
          } catch (readErr) {
            if (isNotFoundError(readErr)) {
              if (this.isTaskAlreadyUploaded(task)) {
                return;
              }
              missingFileAttempts++;
              if (missingFileAttempts >= MAX_MISSING_FILE_RETRIES) {
                this.telemetry.lastError = `Skipped missing local file ${task.filename}`;
                this.emitTelemetry();
                return;
              }
            }
            throw readErr;
          }

          await this.s3.putObject(
            this.objectKey(task.filename),
            bytes,
            task.contentType,
            task.cacheControl
          );

          objectUploaded = true;
          this.telemetry.bytesUploaded += bytes.byteLength;
          this.telemetry.lastError = null;

          if (task.isInit) {
            this.manifest.uploadedInit = true;
          } else if (task.segmentIndex !== undefined && this.manifest.segments[task.segmentIndex]) {
            this.manifest.segments[task.segmentIndex]!.uploaded = true;
            this.telemetry.segmentsUploaded = this.manifest.segments.filter((s) => s.uploaded).length;
          }
          this.emitTelemetry();
        }

        await this.opfs.writeManifest(this.manifest);
        await this.opfs.deleteFile(task.filename);
        return;
      } catch (err) {
        if (this.cancelled) return;
        attempt++;
        const msg = err instanceof Error ? err.message : String(err);
        this.telemetry.lastError = `Retry #${attempt}: ${msg}`;
        this.emitTelemetry();
        const backoffMs = Math.min(15_000, 500 * Math.pow(2, Math.min(attempt, 5)));
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }
  }

  private async publishLivePlaylistBestEffort(): Promise<void> {
    if (this.cancelled || this.finalizing || this.finalized) return;
    const uploadedSegs = this.manifest.segments.filter((s) => s.uploaded);
    if (!this.manifest.uploadedInit || uploadedSegs.length === 0) return;

    const playlist = buildHlsPlaylist({
      initSegmentFilename: 'init.mp4',
      segments: uploadedSegs,
      ended: false,
    });

    const putOp = (async () => {
      try {
        this.lastLivePlaylistPutMs = Date.now();
        await this.s3.putObject(
          this.objectKey('index.m3u8'),
          playlist,
          'application/vnd.apple.mpegurl',
          'no-store'
        );
      } catch {
        // Non-fatal during live recording: finalize() writes the authoritative VOD playlist
      } finally {
        this.lastLivePlaylistPutMs = Date.now();
      }
    })();

    this.livePlaylistPromise = putOp;
    try {
      await putOp;
    } finally {
      if (this.livePlaylistPromise === putOp) {
        this.livePlaylistPromise = null;
      }
    }
  }

  private async putObjectWithRetry(
    key: string,
    body: Uint8Array | string,
    contentType: string,
    cacheControl: string,
    maxAttempts = 5
  ): Promise<string> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await this.s3.putObject(key, body, contentType, cacheControl);
      } catch (err) {
        lastErr = err;
        if (attempt === maxAttempts || this.cancelled) throw err;
        const backoffMs = Math.min(8_000, 500 * Math.pow(2, attempt - 1));
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }
    throw lastErr;
  }

  async waitForAllUploads(): Promise<void> {
    if (!this.running && this.queue.length === 0) return;
    await new Promise<void>((resolve) => {
      this.drainResolvers.push(resolve);
    });
  }

  async finalize(thumbnailJpeg?: Uint8Array): Promise<VideoMeta> {
    this.finalizing = true;
    await this.enqueueChain.catch(() => {});
    await this.waitForAllUploads();
    if (this.livePlaylistPromise) {
      await this.livePlaylistPromise.catch(() => {});
    }
    this.finalized = true;

    const uploadedSegs = this.manifest.segments.filter((s) => s.uploaded);
    if (!this.manifest.uploadedInit || uploadedSegs.length === 0) {
      throw new Error('Recording has no uploaded segments to finalize');
    }

    // Respect Cloudflare R2's 1 write/sec per-key limit if a live index.m3u8 PUT just ran
    const sinceLivePlaylist = Date.now() - this.lastLivePlaylistPutMs;
    if (this.lastLivePlaylistPutMs > 0 && sinceLivePlaylist < FINAL_PLAYLIST_COOLDOWN_MS) {
      await new Promise((resolve) => setTimeout(resolve, FINAL_PLAYLIST_COOLDOWN_MS - sinceLivePlaylist));
    }

    // 1. Write final VOD playlist (#EXT-X-ENDLIST)
    const vodPlaylist = buildHlsPlaylist({
      initSegmentFilename: 'init.mp4',
      segments: uploadedSegs,
      ended: true,
    });
    const manifestUrl = await this.putObjectWithRetry(
      this.objectKey('index.m3u8'),
      vodPlaylist,
      'application/vnd.apple.mpegurl',
      'public, max-age=3600'
    );

    // 2. Upload thumbnail if captured
    let thumbnailUrl = '';
    if (thumbnailJpeg && thumbnailJpeg.byteLength > 0) {
      thumbnailUrl = await this.putObjectWithRetry(
        this.objectKey('thumbnail.jpg'),
        thumbnailJpeg,
        'image/jpeg',
        'public, max-age=31536000, immutable'
      );
    }

    const durationSec = uploadedSegs.reduce((sum, s) => sum + s.durationSec, 0);

    // 3. Optionally register clean short link on the hosted Watch Worker
    let shortId: string | undefined;
    let shareUrl: string | undefined;
    let manageSecret: string | undefined;

    if (this.watchService.enabled && this.watchService.baseUrl.trim()) {
      try {
        const apiBase = normalizeBaseUrl(this.watchService.baseUrl);
        const res = await fetch(`${apiBase}/api/videos`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            manifestUrl,
            thumbnailUrl: thumbnailUrl || undefined,
            title: this.manifest.title,
            durationSec,
            width: this.manifest.width,
            height: this.manifest.height,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as CreateShortLinkResponse;
          shortId = data.shortId;
          shareUrl = data.shareUrl;
          manageSecret = data.manageSecret;
        }
      } catch {
        // Fallback cleanly to direct manifest URL if watch service is unreachable
      }
    }

    const meta: VideoMeta = {
      videoId: this.manifest.videoId,
      title: this.manifest.title,
      createdAt: this.manifest.createdAt,
      durationSec,
      width: this.manifest.width,
      height: this.manifest.height,
      segmentCount: uploadedSegs.length,
      manifestUrl,
      thumbnailUrl,
      shortId,
      shareUrl: shareUrl ?? manifestUrl,
      manageSecret,
    };

    // 4. Persist meta.json inside the user's R2 bucket & update fast _index.json catalog
    await this.putObjectWithRetry(
      this.objectKey('meta.json'),
      JSON.stringify(meta, null, 2),
      'application/json',
      'no-cache'
    );
    await upsertVideoInIndex(this.storage, meta);

    // 5. Clean up local OPFS buffer
    await OpfsSessionStore.removeSession(this.opfs.videoId);
    return meta;
  }

  /**
   * Cancels in-progress uploads, wipes local OPFS buffer, and cleans up any segments
   * already uploaded to R2 for this discarded take.
   */
  async discard(): Promise<void> {
    this.cancelled = true;
    this.finalizing = true;
    this.finalized = true;
    this.queue.length = 0;
    await this.enqueueChain.catch(() => {});
    await OpfsSessionStore.removeSession(this.opfs.videoId);
    await deleteVideoFolderPrefix(this.storage, this.opfs.videoId);
  }

  static publicPreviewUrl(storage: S3StorageConfig, videoId: string): string {
    return buildPublicObjectUrl(storage, buildObjectKey(storage, `${videoId}/index.m3u8`));
  }
}
