export type WebcamCorner = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';

export interface CompositorOptions {
  width: number;
  height: number;
  webcamCorner: WebcamCorner;
  webcamSizePct: number;
  showBakedBubble?: boolean;
}

type TrackProcessorCtor = new (init: { track: MediaStreamTrack }) => {
  readable: ReadableStream<VideoFrame>;
};

/**
 * GPU-backed Canvas compositor that merges Screen/Window/Tab capture with a crisp
 * circular webcam bubble. Uses MediaStreamTrackProcessor for screen frames (zero background
 * tab throttling) and a DOM-mounted playing <video> element for webcam frames (100% reliable
 * across Windows webcam drivers).
 */
export class VideoCompositor {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly hiddenHost: HTMLDivElement;
  private screenVideo: HTMLVideoElement | null = null;
  private camVideo: HTMLVideoElement | null = null;
  private latestScreenFrame: VideoFrame | null = null;
  private latestCamFrame: VideoFrame | null = null;
  private destroyed = false;
  private options: CompositorOptions;
  private screenReadyResolve: (() => void) | null = null;
  private screenReadyPromise: Promise<void>;

  constructor(screenStream: MediaStream, cameraStream: MediaStream | null, options: CompositorOptions) {
    this.options = { showBakedBubble: true, ...options };
    this.canvas = document.createElement('canvas');
    this.canvas.width = options.width;
    this.canvas.height = options.height;

    // Do NOT pass desynchronized: true — on Windows ANGLE it can drop clipped secondary draws before VideoFrame readback
    const ctx = this.canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Failed to acquire 2D canvas context');
    this.ctx = ctx;

    // Keep an offscreen DOM host so Chrome actively decodes attached <video> streams
    this.hiddenHost = document.createElement('div');
    this.hiddenHost.style.cssText =
      'position:fixed;left:-9999px;top:-9999px;width:4px;height:4px;opacity:0.001;pointer-events:none;overflow:hidden;';
    document.body.appendChild(this.hiddenHost);

    this.screenReadyPromise = new Promise<void>((resolve) => {
      this.screenReadyResolve = resolve;
    });

    const TrackProcessor = (window as unknown as { MediaStreamTrackProcessor?: TrackProcessorCtor })
      .MediaStreamTrackProcessor;
    const screenTrack = screenStream.getVideoTracks()[0];

    if (TrackProcessor && screenTrack) {
      this.pumpVideoFrames(TrackProcessor, screenTrack, 'screen');
    } else {
      this.screenVideo = this.createMountedVideo(screenStream);
      void waitForVideo(this.screenVideo).then(() => this.screenReadyResolve?.());
    }

    if (cameraStream && cameraStream.getVideoTracks().length > 0) {
      // Mount an active <video> element AND pump VideoFrames so Windows camera drivers always produce frames
      this.camVideo = this.createMountedVideo(cameraStream);
      const camTrack = cameraStream.getVideoTracks()[0];
      if (TrackProcessor && camTrack) {
        this.pumpVideoFrames(TrackProcessor, camTrack, 'cam');
      }
    }
  }

  private createMountedVideo(stream: MediaStream): HTMLVideoElement {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    video.width = 320;
    video.height = 240;
    this.hiddenHost.appendChild(video);
    void video.play().catch(() => {});
    return video;
  }

  private pumpVideoFrames(
    TrackProcessor: TrackProcessorCtor,
    track: MediaStreamTrack,
    target: 'screen' | 'cam'
  ): void {
    try {
      const processor = new TrackProcessor({ track });
      const reader = processor.readable.getReader();

      void (async () => {
        try {
          while (!this.destroyed) {
            const { value, done } = await reader.read();
            if (done || !value) break;
            if (target === 'screen') {
              this.latestScreenFrame?.close();
              this.latestScreenFrame = value;
              if (this.screenReadyResolve) {
                this.screenReadyResolve();
                this.screenReadyResolve = null;
              }
            } else {
              this.latestCamFrame?.close();
              this.latestCamFrame = value;
            }
          }
        } catch {
          // Track ended cleanly
        } finally {
          reader.releaseLock();
        }
      })();
    } catch {
      // Fallback to mounted <video> element
    }
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  updateOptions(partial: Partial<CompositorOptions>): void {
    this.options = { ...this.options, ...partial };
  }

  async waitUntilReady(): Promise<void> {
    const waiters: Promise<void>[] = [
      Promise.race([
        this.screenReadyPromise,
        new Promise<void>((resolve) => setTimeout(resolve, 1500)),
      ]),
    ];
    if (this.camVideo) {
      waiters.push(waitForVideo(this.camVideo));
    }
    await Promise.all(waiters);
  }

  /**
   * Renders one composite frame onto the canvas and returns a WebCodecs VideoFrame.
   */
  renderFrame(timestampUs: number): VideoFrame {
    const { width, height, webcamCorner, webcamSizePct, showBakedBubble } = this.options;
    const ctx = this.ctx;

    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, width, height);

    // Draw screen with aspect-ratio-preserving letterbox
    const screenSource: CanvasImageSource | null =
      this.latestScreenFrame ??
      (this.screenVideo && this.screenVideo.readyState >= 2 ? this.screenVideo : null);

    if (screenSource) {
      const svW =
        this.latestScreenFrame?.displayWidth ||
        this.screenVideo?.videoWidth ||
        width;
      const svH =
        this.latestScreenFrame?.displayHeight ||
        this.screenVideo?.videoHeight ||
        height;
      const scale = Math.min(width / svW, height / svH);
      const drawW = Math.round(svW * scale);
      const drawH = Math.round(svH * scale);
      const offsetX = Math.round((width - drawW) / 2);
      const offsetY = Math.round((height - drawH) / 2);
      ctx.drawImage(screenSource, offsetX, offsetY, drawW, drawH);
    }

    // Draw circular webcam bubble if active & enabled
    if (showBakedBubble !== false) {
      // Prefer the active mounted <video> element (most consistent across Windows webcams), falling back to VideoFrame
      const videoReady =
        this.camVideo && this.camVideo.readyState >= 2 && this.camVideo.videoWidth > 0;
      const camSource: CanvasImageSource | null = videoReady
        ? this.camVideo
        : this.latestCamFrame;

      if (camSource) {
        const cw = videoReady
          ? this.camVideo!.videoWidth
          : this.latestCamFrame!.codedWidth || this.latestCamFrame!.displayWidth || 640;
        const ch = videoReady
          ? this.camVideo!.videoHeight
          : this.latestCamFrame!.codedHeight || this.latestCamFrame!.displayHeight || 480;

        const diameter = Math.round(Math.min(width, height) * (webcamSizePct / 100));
        const radius = diameter / 2;
        const margin = Math.round(Math.min(width, height) * 0.035);

        const cx =
          webcamCorner === 'bottom-left' || webcamCorner === 'top-left'
            ? margin + radius
            : width - margin - radius;
        const cy =
          webcamCorner === 'top-left' || webcamCorner === 'top-right'
            ? margin + radius
            : height - margin - radius;

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.fillStyle = '#18181b';
        ctx.fill();
        ctx.clip();

        // Center-crop and mirror camera horizontally for natural self-view
        const cropSize = Math.min(cw, ch);
        const sx = Math.max(0, (cw - cropSize) / 2);
        const sy = Math.max(0, (ch - cropSize) / 2);

        ctx.translate(cx, cy);
        ctx.scale(-1, 1);
        ctx.drawImage(camSource, sx, sy, cropSize, cropSize, -radius, -radius, diameter, diameter);
        ctx.restore();

        // Subtle crisp ring around bubble
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.stroke();
        ctx.restore();
      }
    }

    return new VideoFrame(this.canvas, { timestamp: timestampUs });
  }

  async captureThumbnailJpeg(): Promise<Uint8Array> {
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 640;
    thumbCanvas.height = Math.round((640 * this.canvas.height) / this.canvas.width);
    const tCtx = thumbCanvas.getContext('2d');
    if (tCtx) {
      tCtx.drawImage(this.canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
    }
    const blob = await new Promise<Blob | null>((resolve) =>
      thumbCanvas.toBlob(resolve, 'image/jpeg', 0.82)
    );
    if (!blob) return new Uint8Array(0);
    return new Uint8Array(await blob.arrayBuffer());
  }

  destroy(): void {
    this.destroyed = true;
    this.latestScreenFrame?.close();
    this.latestCamFrame?.close();
    this.latestScreenFrame = null;
    this.latestCamFrame = null;
    if (this.screenVideo) {
      this.screenVideo.srcObject = null;
      this.screenVideo = null;
    }
    if (this.camVideo) {
      this.camVideo.srcObject = null;
      this.camVideo = null;
    }
    this.hiddenHost.remove();
  }
}

function waitForVideo(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timeout = setTimeout(resolve, 2000);
    const onReady = () => {
      clearTimeout(timeout);
      video.removeEventListener('loadeddata', onReady);
      resolve();
    };
    video.addEventListener('loadeddata', onReady);
  });
}
