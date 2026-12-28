import {
  generateVideoId,
  type S3StorageConfig,
  type VideoMeta,
  type WatchServiceConfig,
} from '@youcap/shared';
import { VideoCompositor, type WebcamCorner } from './compositor';
import {
  buildAacLcAudioSpecificConfig,
  createInitSegment,
  createMediaSegment,
  type AudioTrackInit,
  type MuxedSample,
  type VideoTrackInit,
} from './fmp4-muxer';
import { LiveHlsUploader, type UploadTelemetry } from './hls-uploader';
import { OpfsSessionStore } from './opfs';

const VIDEO_TIMESCALE = 90_000;
const SEGMENT_DURATION_SEC = 4;

export interface StartRecordingParams {
  title: string;
  storage: S3StorageConfig;
  watchService: WatchServiceConfig;
  quality: '1080p' | '720p';
  fps: 30 | 60;
  includeCamera: boolean;
  includeMic: boolean;
  cameraDeviceId?: string;
  micDeviceId?: string;
  existingCameraStream?: MediaStream | null;
  showBakedBubble?: boolean;
  webcamCorner: WebcamCorner;
  webcamSizePct: number;
  countdownSec?: number;
  onCountdown?: (remaining: number) => void;
  onDisplaySurface?: (surface: string | undefined) => void;
  onCameraStream?: (stream: MediaStream | null) => void;
  onTelemetry: (telemetry: UploadTelemetry) => void;
  onElapsedSec: (sec: number) => void;
  onPreviewCanvas: (canvas: HTMLCanvasElement) => void;
  onError: (message: string) => void;
}

function copyBufferSource(src: AllowSharedBufferSource): Uint8Array {
  if (ArrayBuffer.isView(src)) {
    return new Uint8Array(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength));
  }
  return new Uint8Array(src.slice(0));
}

export class LiveRecorderEngine {
  private screenStream: MediaStream | null = null;
  private cameraStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private compositor: VideoCompositor | null = null;
  private videoEncoder: VideoEncoder | null = null;
  private audioEncoder: AudioEncoder | null = null;
  private uploader: LiveHlsUploader | null = null;

  private tickWorker: Worker | null = null;
  private audioReaderCancel = false;
  private isRecording = false;
  private isPaused = false;
  private pauseStartedPerfMs = 0;
  private pausedTotalMs = 0;
  private startPerfMs = 0;
  private frameIndex = 0;
  private lastFrameTimestampUs = -1;
  private lastKeyframeTimestampUs = 0;
  private pendingSegmentWrites: Promise<void>[] = [];

  private width = 1920;
  private height = 1080;
  private fps = 30;
  private audioSampleRate = 48_000;
  private audioChannels = 2;

  private avcC: Uint8Array | null = null;
  private audioSpecificConfig: Uint8Array | null = null;
  private initUploaded = false;
  private hasAudioTrack = false;

  private segmentIndex = 0;
  private pendingVideoSamples: Array<{ data: Uint8Array; timestampUs: number; isKeyFrame: boolean }> = [];
  private pendingAudioSamples: Array<{ data: Uint8Array; timestampUs: number; durationUs: number }> = [];
  private videoDecodeTime = 0;
  private audioDecodeTime = 0;
  private segmentStartUs = 0;
  private thumbnailJpeg: Uint8Array | undefined;
  private audioTimestampOffsetUs: number | null = null;

  async start(params: StartRecordingParams): Promise<void> {
    this.width = params.quality === '1080p' ? 1920 : 1280;
    this.height = params.quality === '1080p' ? 1080 : 720;
    this.fps = params.fps;

    // 1. Warm up optional webcam + mic FIRST so recording begins immediately when user clicks "Share"
    if (params.includeCamera) {
      if (params.existingCameraStream && params.existingCameraStream.active) {
        this.cameraStream = params.existingCameraStream;
      } else {
        this.cameraStream = await navigator.mediaDevices.getUserMedia({
          video: {
            ...(params.cameraDeviceId ? { deviceId: { exact: params.cameraDeviceId } } : {}),
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });
      }
      params.onCameraStream?.(this.cameraStream);
    }
    if (params.includeMic) {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(params.micDeviceId ? { deviceId: { exact: params.micDeviceId } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    }

    // 2. Capture screen (+ system audio if user enables it in Chrome picker)
    try {
      this.screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: this.fps, max: this.fps },
          width: { ideal: this.width },
          height: { ideal: this.height },
        },
        audio: true,
      });
    } catch (err) {
      this.cleanupMedia();
      throw err;
    }

    // 3. Set up GPU compositor & report captured surface (e.g. 'monitor' vs 'window' vs 'browser')
    const screenTrack = this.screenStream.getVideoTracks()[0];
    const displaySurface = (screenTrack?.getSettings() as MediaTrackSettings & { displaySurface?: string })
      ?.displaySurface;
    params.onDisplaySurface?.(displaySurface);

    this.compositor = new VideoCompositor(this.screenStream, this.cameraStream, {
      width: this.width,
      height: this.height,
      webcamCorner: params.webcamCorner,
      webcamSizePct: params.webcamSizePct,
      showBakedBubble: params.showBakedBubble ?? true,
    });
    await this.compositor.waitUntilReady();
    params.onPreviewCanvas(this.compositor.getCanvas());

    // Optional 3-2-1 countdown after user clicks Share so they have time to switch to VS Code / clear throat
    const countdown = params.countdownSec ?? 0;
    if (countdown > 0) {
      for (let rem = countdown; rem >= 1; rem--) {
        params.onCountdown?.(rem);
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      params.onCountdown?.(0);
    }

    // 4. Create crash-safe OPFS session & Live HLS Uploader
    const videoId = generateVideoId();
    const opfs = await OpfsSessionStore.create(videoId, {
      title: params.title || `Recording ${new Date().toLocaleTimeString()}`,
      createdAt: new Date().toISOString(),
      width: this.width,
      height: this.height,
    });
    const manifest = (await opfs.readManifest())!;
    this.uploader = new LiveHlsUploader(
      params.storage,
      params.watchService,
      opfs,
      params.onTelemetry
    );
    await this.uploader.init(manifest);

    // 5. Configure WebCodecs AudioEncoder (AAC-LC) if any audio source exists & AAC is supported
    const mixedAudioTrack = this.setupAudioMixer();
    if (this.audioContext && this.audioContext.state === 'suspended') {
      await this.audioContext.resume().catch(() => {});
    }
    if (mixedAudioTrack) {
      this.audioSampleRate = this.audioContext?.sampleRate ?? 48_000;
      const aacSupport = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: this.audioSampleRate,
        numberOfChannels: this.audioChannels,
        bitrate: 128_000,
      }).catch(() => ({ supported: false }));

      if (aacSupport.supported) {
        this.hasAudioTrack = true;
        this.audioEncoder = new AudioEncoder({
          output: (chunk, meta) => this.handleAudioChunk(chunk, meta),
          error: (err) => params.onError(`AudioEncoder error: ${err.message}`),
        });
        this.audioEncoder.configure({
          codec: 'mp4a.40.2',
          sampleRate: this.audioSampleRate,
          numberOfChannels: this.audioChannels,
          bitrate: 128_000,
        });
        this.pumpAudioTrack(mixedAudioTrack);
      }
    }

    // 6. Configure WebCodecs VideoEncoder (Constrained Baseline H.264 + realtime latency = zero B-frames & instant frame 0)
    const codecCandidates = ['avc1.42e02a', 'avc1.42002a', 'avc1.42001f', 'avc1.4d002a'];
    let chosenCodec = codecCandidates[0]!;
    for (const candidate of codecCandidates) {
      const support = await VideoEncoder.isConfigSupported({
        codec: candidate,
        width: this.width,
        height: this.height,
        bitrate: params.quality === '1080p' ? 3_500_000 : 2_000_000,
        framerate: this.fps,
        latencyMode: 'realtime',
      }).catch(() => ({ supported: false }));
      if (support.supported) {
        chosenCodec = candidate;
        break;
      }
    }

    this.videoEncoder = new VideoEncoder({
      output: (chunk, meta) => this.handleVideoChunk(chunk, meta),
      error: (err) => params.onError(`VideoEncoder error: ${err.message}`),
    });

    this.videoEncoder.configure({
      codec: chosenCodec,
      width: this.width,
      height: this.height,
      bitrate: params.quality === '1080p' ? 3_500_000 : 2_000_000,
      framerate: this.fps,
      hardwareAcceleration: 'prefer-hardware',
      avc: { format: 'avc' },
      latencyMode: 'realtime',
    });

    // 7. Start frame capture loop with wall-clock timestamps & forced keyframes every SEGMENT_DURATION_SEC
    this.isRecording = true;
    this.isPaused = false;
    this.pausedTotalMs = 0;
    this.pauseStartedPerfMs = 0;
    this.startPerfMs = performance.now();
    this.frameIndex = 0;
    this.lastFrameTimestampUs = -1;
    this.lastKeyframeTimestampUs = 0;
    this.pendingSegmentWrites = [];
    const frameIntervalMs = 1000 / this.fps;

    this.screenStream.getVideoTracks()[0]?.addEventListener('ended', () => {
      // User clicked Chrome's "Stop sharing" banner
      window.dispatchEvent(new CustomEvent('youcap-stream-ended'));
    });

    // Use a bundled MV3-safe Web Worker timer so Chrome does not throttle FPS when switching away to VS Code / other tabs
    this.tickWorker = new Worker(new URL('./tick-worker.ts', import.meta.url), { type: 'module' });
    this.tickWorker.onmessage = () => {
      if (!this.isRecording || this.isPaused || !this.compositor || !this.videoEncoder) return;
      if (this.videoEncoder.encodeQueueSize > 8) return; // Backpressure guard

      const elapsedMs = performance.now() - this.startPerfMs - this.pausedTotalMs;
      params.onElapsedSec(elapsedMs / 1000);

      // Use real monotonic wall-clock microseconds so playback is ALWAYS 1.0x real-time even if FPS dips
      const rawTsUs = Math.round(elapsedMs * 1000);
      const timestampUs =
        this.lastFrameTimestampUs < 0 ? 0 : Math.max(this.lastFrameTimestampUs + 1000, rawTsUs);
      this.lastFrameTimestampUs = timestampUs;

      const frame = this.compositor.renderFrame(timestampUs);

      // Capture clean thumbnail ~1s in so Slack/Discord cards show real content
      if (elapsedMs >= 1000 && !this.thumbnailJpeg) {
        void this.compositor.captureThumbnailJpeg().then((jpg) => {
          this.thumbnailJpeg = jpg;
        });
      }

      const keyFrame =
        this.frameIndex === 0 ||
        timestampUs - this.lastKeyframeTimestampUs >= SEGMENT_DURATION_SEC * 1_000_000;
      if (keyFrame) {
        this.lastKeyframeTimestampUs = timestampUs;
      }

      this.videoEncoder.encode(frame, { keyFrame });
      frame.close();
      this.frameIndex++;
    };
    this.tickWorker.postMessage({ start: true, ms: frameIntervalMs });

    void chrome.runtime.sendMessage({ type: 'SET_RECORDING_BADGE', active: true }).catch(() => {});
  }

  pause(): void {
    if (!this.isRecording || this.isPaused) return;
    this.isPaused = true;
    this.pauseStartedPerfMs = performance.now();
  }

  resume(): void {
    if (!this.isRecording || !this.isPaused) return;
    this.pausedTotalMs += performance.now() - this.pauseStartedPerfMs;
    this.isPaused = false;
  }

  updateWebcamLayout(corner: WebcamCorner, sizePct: number, showBakedBubble?: boolean): void {
    this.compositor?.updateOptions({
      webcamCorner: corner,
      webcamSizePct: sizePct,
      ...(showBakedBubble !== undefined ? { showBakedBubble } : {}),
    });
  }

  private setupAudioMixer(): MediaStreamTrack | null {
    const systemAudioTracks = this.screenStream?.getAudioTracks() ?? [];
    const micAudioTracks = this.micStream?.getAudioTracks() ?? [];
    if (systemAudioTracks.length === 0 && micAudioTracks.length === 0) {
      return null;
    }

    this.audioContext = new AudioContext({ sampleRate: this.audioSampleRate });
    const dest = this.audioContext.createMediaStreamDestination();

    if (systemAudioTracks.length > 0) {
      const sysStream = new MediaStream(systemAudioTracks);
      const sysSource = this.audioContext.createMediaStreamSource(sysStream);
      sysSource.connect(dest);
    }
    if (micAudioTracks.length > 0) {
      const micOnly = new MediaStream(micAudioTracks);
      const micSource = this.audioContext.createMediaStreamSource(micOnly);
      micSource.connect(dest);
    }

    return dest.stream.getAudioTracks()[0] ?? null;
  }

  private pumpAudioTrack(track: MediaStreamTrack): void {
    const TrackProcessor = (window as unknown as {
      MediaStreamTrackProcessor?: new (init: { track: MediaStreamTrack }) => {
        readable: ReadableStream<AudioData>;
      };
    }).MediaStreamTrackProcessor;

    if (!TrackProcessor) return;
    const processor = new TrackProcessor({ track });
    const reader = processor.readable.getReader();

    void (async () => {
      try {
        while (!this.audioReaderCancel) {
          const { value, done } = await reader.read();
          if (done || !value) break;
          if (!this.isRecording || this.isPaused || !this.audioEncoder) {
            value.close();
            continue;
          }
          if (this.audioTimestampOffsetUs === null) {
            this.audioTimestampOffsetUs = value.timestamp;
          }
          this.audioEncoder.encode(value);
          value.close();
        }
      } catch {
        // Track ended cleanly on stop
      } finally {
        reader.releaseLock();
      }
    })();
  }

  private handleVideoChunk(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata): void {
    if (!this.avcC && meta?.decoderConfig?.description) {
      this.avcC = copyBufferSource(meta.decoderConfig.description);
      this.maybeEmitInitSegment();
    }

    const bytes = new Uint8Array(chunk.byteLength);
    chunk.copyTo(bytes);

    // On every new keyframe after the first, flush the completed segment right to OPFS + R2!
    if (
      chunk.type === 'key' &&
      this.pendingVideoSamples.length > 0 &&
      chunk.timestamp - this.segmentStartUs >= (SEGMENT_DURATION_SEC - 0.5) * 1_000_000
    ) {
      this.flushCurrentSegment(chunk.timestamp);
    }

    if (this.pendingVideoSamples.length === 0) {
      this.segmentStartUs = chunk.timestamp;
    }

    this.pendingVideoSamples.push({
      data: bytes,
      timestampUs: chunk.timestamp,
      isKeyFrame: chunk.type === 'key',
    });
  }

  private handleAudioChunk(chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata): void {
    if (!this.audioSpecificConfig && meta?.decoderConfig?.description) {
      this.audioSpecificConfig = copyBufferSource(meta.decoderConfig.description);
      this.maybeEmitInitSegment();
    }

    const bytes = new Uint8Array(chunk.byteLength);
    chunk.copyTo(bytes);
    const relTs =
      this.audioTimestampOffsetUs !== null ? chunk.timestamp - this.audioTimestampOffsetUs : chunk.timestamp;

    this.pendingAudioSamples.push({
      data: bytes,
      timestampUs: Math.max(0, relTs),
      durationUs: chunk.duration ?? Math.round((1024 * 1_000_000) / this.audioSampleRate),
    });
  }

  private maybeEmitInitSegment(): void {
    if (this.initUploaded || !this.avcC || !this.uploader) return;

    const videoInit: VideoTrackInit = {
      width: this.width,
      height: this.height,
      timescale: VIDEO_TIMESCALE,
      avcC: this.avcC,
    };

    let audioInit: AudioTrackInit | undefined;
    if (this.hasAudioTrack) {
      audioInit = {
        sampleRate: this.audioSampleRate,
        channelCount: this.audioChannels,
        audioSpecificConfig:
          this.audioSpecificConfig ??
          buildAacLcAudioSpecificConfig(this.audioSampleRate, this.audioChannels),
      };
    }

    const initBytes = createInitSegment(videoInit, audioInit);
    this.initUploaded = true;
    this.pendingSegmentWrites.push(this.uploader.enqueueInitSegment(initBytes));
  }

  private flushCurrentSegment(nextSegmentStartUs?: number): void {
    if (!this.uploader || this.pendingVideoSamples.length === 0) return;
    if (!this.initUploaded) {
      this.maybeEmitInitSegment();
    }

    const rawVideo = this.pendingVideoSamples.splice(0);
    const defaultFrameTicks = Math.round(VIDEO_TIMESCALE / this.fps);
    let totalVideoTicks = 0;

    const videoSamples: MuxedSample[] = rawVideo.map((sample, idx) => {
      const nextTs =
        idx + 1 < rawVideo.length
          ? rawVideo[idx + 1]!.timestampUs
          : nextSegmentStartUs ?? sample.timestampUs + Math.round(1_000_000 / this.fps);
      const durTicks = Math.max(
        1,
        Math.round(((nextTs - sample.timestampUs) * VIDEO_TIMESCALE) / 1_000_000) || defaultFrameTicks
      );
      totalVideoTicks += durTicks;
      return {
        data: sample.data,
        duration: durTicks,
        isKeyFrame: sample.isKeyFrame,
      };
    });

    // Pull audio samples belonging to this segment window
    let audioSamples: MuxedSample[] | undefined;
    let totalAudioTicks = 0;
    if (this.hasAudioTrack && this.pendingAudioSamples.length > 0) {
      const cutoffUs = nextSegmentStartUs ?? Number.MAX_SAFE_INTEGER;
      const picked: typeof this.pendingAudioSamples = [];
      while (
        this.pendingAudioSamples.length > 0 &&
        this.pendingAudioSamples[0]!.timestampUs < cutoffUs
      ) {
        picked.push(this.pendingAudioSamples.shift()!);
      }
      if (picked.length > 0) {
        audioSamples = picked.map((s) => {
          const ticks = Math.max(1, Math.round((s.durationUs * this.audioSampleRate) / 1_000_000));
          totalAudioTicks += ticks;
          return {
            data: s.data,
            duration: ticks,
            isKeyFrame: true,
          };
        });
      }
    }

    const segBytes = createMediaSegment({
      sequenceNumber: this.segmentIndex + 1,
      videoBaseDecodeTime: this.videoDecodeTime,
      videoSamples,
      audioBaseDecodeTime: this.audioDecodeTime,
      audioSamples,
    });

    const durationSec = totalVideoTicks / VIDEO_TIMESCALE;
    const currentIdx = this.segmentIndex++;
    this.videoDecodeTime += totalVideoTicks;
    this.audioDecodeTime += totalAudioTicks;

    this.pendingSegmentWrites.push(this.uploader.enqueueMediaSegment(currentIdx, segBytes, durationSec));
  }

  async stop(): Promise<VideoMeta> {
    this.isRecording = false;
    this.audioReaderCancel = true;

    if (this.tickWorker) {
      this.tickWorker.postMessage({ start: false });
      this.tickWorker.terminate();
      this.tickWorker = null;
    }

    // Grab final thumbnail if we stopped under 1s
    if (!this.thumbnailJpeg && this.compositor) {
      this.thumbnailJpeg = await this.compositor.captureThumbnailJpeg();
    }

    if (this.videoEncoder && this.videoEncoder.state === 'configured') {
      await this.videoEncoder.flush();
      this.videoEncoder.close();
    }
    if (this.audioEncoder && this.audioEncoder.state === 'configured') {
      await this.audioEncoder.flush();
      this.audioEncoder.close();
    }

    // Flush the trailing partial segment and wait until ALL OPFS writes are enqueued before finalizing
    this.flushCurrentSegment();
    await Promise.all(this.pendingSegmentWrites);
    this.pendingSegmentWrites = [];

    // Stop media tracks immediately so Chrome's red recording indicator clears right away
    this.cleanupMedia();
    void chrome.runtime.sendMessage({ type: 'SET_RECORDING_BADGE', active: false }).catch(() => {});

    if (!this.uploader) {
      throw new Error('Uploader not initialized');
    }

    return this.uploader.finalize(this.thumbnailJpeg);
  }

  async discard(): Promise<void> {
    this.isRecording = false;
    this.isPaused = false;
    this.audioReaderCancel = true;

    if (this.tickWorker) {
      this.tickWorker.postMessage({ start: false });
      this.tickWorker.terminate();
      this.tickWorker = null;
    }

    if (this.videoEncoder && this.videoEncoder.state !== 'closed') {
      try { this.videoEncoder.close(); } catch { /* ignore */ }
    }
    if (this.audioEncoder && this.audioEncoder.state !== 'closed') {
      try { this.audioEncoder.close(); } catch { /* ignore */ }
    }

    this.pendingVideoSamples = [];
    this.pendingAudioSamples = [];
    this.cleanupMedia();
    void chrome.runtime.sendMessage({ type: 'SET_RECORDING_BADGE', active: false }).catch(() => {});

    if (this.uploader) {
      await this.uploader.discard();
    }
  }

  private cleanupMedia(): void {
    this.screenStream?.getTracks().forEach((t) => t.stop());
    this.cameraStream?.getTracks().forEach((t) => t.stop());
    this.micStream?.getTracks().forEach((t) => t.stop());
    void this.audioContext?.close().catch(() => {});
    this.compositor?.destroy();
    this.screenStream = null;
    this.cameraStream = null;
    this.micStream = null;
    this.audioContext = null;
    this.compositor = null;
  }
}
