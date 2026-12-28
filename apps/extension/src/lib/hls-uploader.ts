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

export class LiveHlsUploader {
  private readonly s3: S3Client;
  private readonly queue: QueuedUploadTask[] = [];
  private running = false;
  private finalized = false;
  private cancelled = false;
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

  async enqueueInitSegment(bytes: Uint8Array): Promise<void> {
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
  }

  async enqueueMediaSegment(index: number, bytes: Uint8Array, durationSec: number): Promise<void> {
    const filename = `seg-${String(index).padStart(5, '0')}.m4s`;
    await this.opfs.writeFile(filename, bytes);

    this.manifest.segments.push({ filename, durationSec, uploaded: false });
    await this.opfs.writeManifest(this.manifest);

    this.telemetry.segmentsCreated = this.manifest.segments.length;
    this.emitTelemetry();

    this.queue.push({
      filename,
      contentType: 'video/iso.segment',
      cacheControl: 'public, max-age=31536000, immutable',
      segmentIndex: this.manifest.segments.length - 1,
    });
    this.kickWorker();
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
    }

    this.running = false;
    const resolvers = this.drainResolvers.splice(0);
    resolvers.forEach((r) => r());
  }

  private async uploadWithRetry(task: QueuedUploadTask): Promise<void> {
    let attempt = 0;
    while (!this.cancelled) {
      try {
        const bytes = await this.opfs.readFile(task.filename);
        await this.s3.putObject(
          this.objectKey(task.filename),
          bytes,
          task.contentType,
          task.cacheControl
        );

        this.telemetry.bytesUploaded += bytes.byteLength;
        this.telemetry.lastError = null;

        if (task.isInit) {
          this.manifest.uploadedInit = true;
        } else if (task.segmentIndex !== undefined && this.manifest.segments[task.segmentIndex]) {
          this.manifest.segments[task.segmentIndex]!.uploaded = true;
          this.telemetry.segmentsUploaded = this.manifest.segments.filter((s) => s.uploaded).length;
        }

        await this.opfs.writeManifest(this.manifest);
        await this.opfs.deleteFile(task.filename);

        // Publish live EVENT playlist after every uploaded segment (never overwrite once finalized to VOD)
        if (!this.finalized && this.manifest.uploadedInit && this.telemetry.segmentsUploaded > 0) {
          const uploadedSegs = this.manifest.segments.filter((s) => s.uploaded);
          const playlist = buildHlsPlaylist({
            initSegmentFilename: 'init.mp4',
            segments: uploadedSegs,
            ended: false,
          });
          await this.s3.putObject(
            this.objectKey('index.m3u8'),
            playlist,
            'application/vnd.apple.mpegurl',
            'no-store'
          );
        }
        return;
      } catch (err) {
        attempt++;
        const msg = err instanceof Error ? err.message : String(err);
        this.telemetry.lastError = `Retry #${attempt}: ${msg}`;
        this.emitTelemetry();
        const backoffMs = Math.min(15_000, 500 * Math.pow(2, Math.min(attempt, 5)));
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }
  }

  async waitForAllUploads(): Promise<void> {
    if (!this.running && this.queue.length === 0) return;
    await new Promise<void>((resolve) => {
      this.drainResolvers.push(resolve);
    });
  }

  async finalize(thumbnailJpeg?: Uint8Array): Promise<VideoMeta> {
    await this.waitForAllUploads();
    this.finalized = true;

    const uploadedSegs = this.manifest.segments.filter((s) => s.uploaded);
    if (!this.manifest.uploadedInit || uploadedSegs.length === 0) {
      throw new Error('Recording has no uploaded segments to finalize');
    }

    // 1. Write final VOD playlist (#EXT-X-ENDLIST)
    const vodPlaylist = buildHlsPlaylist({
      initSegmentFilename: 'init.mp4',
      segments: uploadedSegs,
      ended: true,
    });
    const manifestUrl = await this.s3.putObject(
      this.objectKey('index.m3u8'),
      vodPlaylist,
      'application/vnd.apple.mpegurl',
      'public, max-age=3600'
    );

    // 2. Upload thumbnail if captured
    let thumbnailUrl = '';
    if (thumbnailJpeg && thumbnailJpeg.byteLength > 0) {
      thumbnailUrl = await this.s3.putObject(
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
    await this.s3.putObject(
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
    this.finalized = true;
    this.queue.length = 0;
    await OpfsSessionStore.removeSession(this.opfs.videoId);
    await deleteVideoFolderPrefix(this.storage, this.opfs.videoId);
  }

  static publicPreviewUrl(storage: S3StorageConfig, videoId: string): string {
    return buildPublicObjectUrl(storage, buildObjectKey(storage, `${videoId}/index.m3u8`));
  }
}
