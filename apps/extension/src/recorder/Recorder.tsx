import React, { useEffect, useRef, useState } from 'react';
import type { ExtensionSettings, VideoMeta } from '@openreel/shared';
import type { WebcamCorner } from '../lib/compositor';
import { LiveHlsUploader, type UploadTelemetry } from '../lib/hls-uploader';
import { OpfsSessionStore, type OpfsSessionManifest } from '../lib/opfs';
import { openFloatingBubble, type FloatingBubbleHandle } from '../lib/pip-bubble';
import { LiveRecorderEngine } from '../lib/recorder-engine';
import { loadSettings } from '../lib/storage';

type RecorderStatus = 'idle' | 'recording' | 'finalizing' | 'done';

export function Recorder() {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [title, setTitle] = useState('');
  const [quality, setQuality] = useState<'1080p' | '720p'>('1080p');
  const [fps, setFps] = useState<30 | 60>(30);
  const [includeCamera, setIncludeCamera] = useState(true);
  const [includeMic, setIncludeMic] = useState(true);
  const [floatingBubble, setFloatingBubble] = useState(true);
  const [bakeBubbleInVideo, setBakeBubbleInVideo] = useState(true);
  const [webcamCorner, setWebcamCorner] = useState<WebcamCorner>('bottom-left');
  const [webcamSizePct, setWebcamSizePct] = useState(18);

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [selectedMicId, setSelectedMicId] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [telemetry, setTelemetry] = useState<UploadTelemetry>({
    segmentsCreated: 0,
    segmentsUploaded: 0,
    inFlight: 0,
    bytesUploaded: 0,
    lastError: null,
  });
  const [result, setResult] = useState<VideoMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [recoverable, setRecoverable] = useState<OpfsSessionManifest[]>([]);
  const [recoveringId, setRecoveringId] = useState<string | null>(null);

  const engineRef = useRef<LiveRecorderEngine | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const previewCamVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewCamStreamRef = useRef<MediaStream | null>(null);
  const pipHandleRef = useRef<FloatingBubbleHandle | null>(null);

  const refreshDevices = async () => {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const vids = list.filter((d) => d.kind === 'videoinput');
      const auds = list.filter((d) => d.kind === 'audioinput');
      setCameras(vids);
      setMics(auds);
      if (!selectedCameraId && vids[0]?.deviceId) setSelectedCameraId(vids[0].deviceId);
      if (!selectedMicId && auds[0]?.deviceId) setSelectedMicId(auds[0].deviceId);
    } catch {
      // Ignore enumerate failure
    }
  };

  useEffect(() => {
    void loadSettings().then((s) => {
      setSettings(s);
      setQuality(s.defaultQuality);
      setFps(s.defaultFps);
      setWebcamCorner(s.webcamCorner);
      setWebcamSizePct(s.webcamSizePct);
    });
    void OpfsSessionStore.listRecoverableSessions().then(setRecoverable);
    void refreshDevices();
  }, []);

  // Keep a live circular webcam preview running in Studio while idle so user can verify their camera before recording
  useEffect(() => {
    if (status === 'recording' || status === 'finalizing') return;

    let cancelled = false;
    const stopPreview = () => {
      previewCamStreamRef.current?.getTracks().forEach((t) => t.stop());
      previewCamStreamRef.current = null;
      if (previewCamVideoRef.current) {
        previewCamVideoRef.current.srcObject = null;
      }
    };

    if (!includeCamera) {
      stopPreview();
      setCameraError(null);
      return;
    }

    void (async () => {
      stopPreview();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            ...(selectedCameraId ? { deviceId: { exact: selectedCameraId } } : {}),
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        previewCamStreamRef.current = stream;
        setCameraError(null);
        if (previewCamVideoRef.current) {
          previewCamVideoRef.current.srcObject = stream;
          void previewCamVideoRef.current.play().catch(() => {});
        }
        void refreshDevices();
      } catch (err) {
        if (!cancelled) {
          setCameraError(err instanceof Error ? err.message : 'Camera unavailable');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [includeCamera, selectedCameraId, status]);

  useEffect(() => {
    return () => {
      previewCamStreamRef.current?.getTracks().forEach((t) => t.stop());
      pipHandleRef.current?.close();
    };
  }, []);

  useEffect(() => {
    const onStreamEnded = () => {
      if (status === 'recording') {
        void handleStop();
      }
    };
    window.addEventListener('openreel-stream-ended', onStreamEnded);
    return () => window.removeEventListener('openreel-stream-ended', onStreamEnded);
  }, [status]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleStart = async () => {
    if (!settings?.storage) {
      void chrome.runtime.openOptionsPage();
      return;
    }

    setError(null);
    setResult(null);
    setElapsedSec(0);

    // Open the always-on-top Floating Bubble PiP window immediately inside the click gesture
    let pipHandle: FloatingBubbleHandle | null = null;
    if (floatingBubble) {
      pipHandle = await openFloatingBubble({
        cameraStream: includeCamera ? previewCamStreamRef.current : null,
        onStop: () => void handleStop(),
      });
      pipHandleRef.current = pipHandle;
    }

    // Hand off the already-warm camera stream to the recorder engine
    const handoffCamStream = includeCamera ? previewCamStreamRef.current : null;
    previewCamStreamRef.current = null;

    const engine = new LiveRecorderEngine();
    engineRef.current = engine;

    try {
      await engine.start({
        title: title.trim() || `Clip ${new Date().toLocaleString()}`,
        storage: settings.storage,
        watchService: settings.watchService,
        quality,
        fps,
        includeCamera,
        includeMic,
        cameraDeviceId: selectedCameraId || undefined,
        micDeviceId: selectedMicId || undefined,
        existingCameraStream: handoffCamStream,
        showBakedBubble: bakeBubbleInVideo,
        webcamCorner,
        webcamSizePct,
        onCameraStream: (stream) => {
          pipHandleRef.current?.setCameraStream(stream);
        },
        onTelemetry: setTelemetry,
        onElapsedSec: (sec) => {
          setElapsedSec(sec);
          pipHandleRef.current?.updateTimer(formatTimer(sec));
        },
        onError: (msg) => setError(msg),
        onPreviewCanvas: (canvas) => {
          const host = canvasHostRef.current;
          if (!host) return;
          host.replaceChildren(canvas);
        },
      });
      setStatus('recording');
    } catch (err) {
      engineRef.current = null;
      pipHandle?.close();
      pipHandleRef.current = null;
      handoffCamStream?.getTracks().forEach((t) => t.stop());
      setError(err instanceof Error ? err.message : 'Failed to start recording');
    }
  };

  const handleStop = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    setStatus('finalizing');
    try {
      const meta = await engine.stop();
      engineRef.current = null;
      pipHandleRef.current?.close();
      pipHandleRef.current = null;
      canvasHostRef.current?.replaceChildren();
      setResult(meta);
      setStatus('done');
      const shareUrl = meta.shareUrl ?? meta.manifestUrl;
      await navigator.clipboard.writeText(shareUrl).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      pipHandleRef.current?.close();
      pipHandleRef.current = null;
      setError(err instanceof Error ? err.message : 'Failed to finalize recording');
      setStatus('idle');
    }
  };

  const handleRecover = async (session: OpfsSessionManifest) => {
    if (!settings?.storage) return;
    setRecoveringId(session.videoId);
    setError(null);
    try {
      const store = await OpfsSessionStore.open(session.videoId);
      const uploader = new LiveHlsUploader(
        settings.storage,
        settings.watchService,
        store,
        setTelemetry
      );
      await uploader.init(session);
      uploader.enqueuePendingFromManifest();
      const meta = await uploader.finalize();
      setResult(meta);
      setStatus('done');
      setRecoverable((prev) => prev.filter((s) => s.videoId !== session.videoId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery failed');
    } finally {
      setRecoveringId(null);
    }
  };

  const handleDiscardRecovery = async (videoId: string) => {
    await OpfsSessionStore.removeSession(videoId);
    setRecoverable((prev) => prev.filter((s) => s.videoId !== videoId));
  };

  const formatMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

  return (
    <div className="container">
      <div className="header">
        <div className="brand">
          <span className="brand-dot" />
          OpenReel Studio
          {status === 'recording' && (
            <span className="badge rec">● LIVE {formatTimer(elapsedSec)}</span>
          )}
        </div>
        <div className="row">
          {settings?.storage && (
            <span className="badge ok">
              {settings.storage.provider.toUpperCase()} · {settings.storage.bucket}
            </span>
          )}
          <button className="btn btn-sm" onClick={() => void chrome.runtime.openOptionsPage()}>
            Storage Settings
          </button>
        </div>
      </div>

      {recoverable.length > 0 && status === 'idle' && (
        <div className="card" style={{ borderColor: 'rgba(250,204,21,0.4)' }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>
            Interrupted Recording Found in Local OPFS Buffer
          </div>
          {recoverable.map((s) => (
            <div className="video-item" key={s.videoId} style={{ marginTop: 8 }}>
              <div className="video-meta">
                <div className="video-title">{s.title}</div>
                <div className="video-sub">
                  {s.segments.length} segments buffered · {new Date(s.createdAt).toLocaleString()}
                </div>
              </div>
              <div className="row">
                <button
                  className="btn btn-primary btn-sm"
                  disabled={recoveringId === s.videoId}
                  onClick={() => void handleRecover(s)}
                >
                  {recoveringId === s.videoId ? 'Publishing…' : 'Recover & Publish'}
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => void handleDiscardRecovery(s.videoId)}
                >
                  Discard
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="preview-stage" style={{ position: 'relative' }}>
        <div
          ref={canvasHostRef}
          style={{
            width: '100%',
            height: '100%',
            display: status === 'recording' || status === 'finalizing' ? 'flex' : 'none',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        />
        {status !== 'recording' && status !== 'finalizing' && (
          <div style={{ textAlign: 'center', padding: 24 }}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>
              {status === 'done' ? 'Recording Published' : 'Ready for Live HLS Capture'}
            </div>
            <div className="muted" style={{ maxWidth: 460 }}>
              4-second fMP4 segments stream directly to your bucket while you record — and a
              floating webcam bubble + Stop button stays on top over VS Code &amp; browser tabs.
            </div>
            {cameraError && includeCamera && (
              <div className="badge warn" style={{ marginTop: 12 }}>
                Camera preview error: {cameraError}
              </div>
            )}
          </div>
        )}

        {/* Live circular webcam preview while idle so you can confirm your camera before hitting Record */}
        {includeCamera && status !== 'recording' && status !== 'finalizing' && (
          <div
            style={{
              position: 'absolute',
              width: 112,
              height: 112,
              borderRadius: '50%',
              overflow: 'hidden',
              border: '3px solid rgba(255,255,255,0.85)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
              background: '#18181b',
              ...(webcamCorner.includes('bottom') ? { bottom: 16 } : { top: 16 }),
              ...(webcamCorner.includes('left') ? { left: 16 } : { right: 16 }),
            }}
          >
            <video
              ref={previewCamVideoRef}
              muted
              autoPlay
              playsInline
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                transform: 'scaleX(-1)',
                display: 'block',
              }}
            />
          </div>
        )}
      </div>

      {error && (
        <div className="card" style={{ borderColor: 'rgba(239,68,68,0.5)' }}>
          <strong style={{ color: '#fca5a5' }}>Error:</strong> {error}
        </div>
      )}

      {status === 'done' && result && (
        <div className="card" style={{ borderColor: 'rgba(34,197,94,0.45)' }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <span className="badge ok">✓ Published Instantly ({result.segmentCount} HLS segments)</span>
            <span className="muted">{formatTimer(result.durationSec)}</span>
          </div>
          <div className="row">
            <input
              className="input"
              readOnly
              value={result.shareUrl ?? result.manifestUrl}
              style={{ flex: 1 }}
            />
            <button
              className="btn btn-primary"
              onClick={() => {
                void navigator.clipboard.writeText(result.shareUrl ?? result.manifestUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
            >
              {copied ? 'Copied Link ✓' : 'Copy Share Link'}
            </button>
            <button
              className="btn"
              onClick={() => void chrome.tabs.create({ url: result.shareUrl ?? result.manifestUrl })}
            >
              Open Watch Page ↗
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <div className="grid-2">
          <div className="field">
            <label>Video Title</label>
            <input
              className="input"
              disabled={status !== 'idle' && status !== 'done'}
              placeholder="e.g. API refactor walkthrough"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Resolution</label>
              <select
                className="select"
                disabled={status === 'recording' || status === 'finalizing'}
                value={quality}
                onChange={(e) => setQuality(e.target.value as '1080p' | '720p')}
              >
                <option value="1080p">1080p (Crisp)</option>
                <option value="720p">720p (Light)</option>
              </select>
            </div>
            <div className="field">
              <label>Framerate</label>
              <select
                className="select"
                disabled={status === 'recording' || status === 'finalizing'}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value) as 30 | 60)}
              >
                <option value={30}>30 FPS</option>
                <option value={60}>60 FPS</option>
              </select>
            </div>
          </div>
        </div>

        {(cameras.length > 0 || mics.length > 0) && (
          <div className="grid-2">
            <div className="field">
              <label>Camera</label>
              <select
                className="select"
                disabled={!includeCamera || status === 'recording' || status === 'finalizing'}
                value={selectedCameraId}
                onChange={(e) => setSelectedCameraId(e.target.value)}
              >
                {cameras.map((c, i) => (
                  <option key={c.deviceId || i} value={c.deviceId}>
                    {c.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Microphone</label>
              <select
                className="select"
                disabled={!includeMic || status === 'recording' || status === 'finalizing'}
                value={selectedMicId}
                onChange={(e) => setSelectedMicId(e.target.value)}
              >
                {mics.map((m, i) => (
                  <option key={m.deviceId || i} value={m.deviceId}>
                    {m.label || `Microphone ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="row" style={{ justifyContent: 'space-between', marginTop: 4 }}>
          <div className="row">
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                disabled={status === 'recording'}
                checked={includeCamera}
                onChange={(e) => setIncludeCamera(e.target.checked)}
              />
              Camera
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                disabled={status === 'recording'}
                checked={includeMic}
                onChange={(e) => setIncludeMic(e.target.checked)}
              />
              Mic
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                disabled={status === 'recording'}
                checked={floatingBubble}
                onChange={(e) => setFloatingBubble(e.target.checked)}
              />
              Floating Bubble Window
            </label>
            {includeCamera && (
              <>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={bakeBubbleInVideo}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setBakeBubbleInVideo(next);
                      engineRef.current?.updateWebcamLayout(webcamCorner, webcamSizePct, next);
                    }}
                  />
                  Bake Circle in Video
                </label>
                <select
                  className="select"
                  style={{ width: 'auto', padding: '5px 8px' }}
                  value={webcamCorner}
                  onChange={(e) => {
                    const corner = e.target.value as WebcamCorner;
                    setWebcamCorner(corner);
                    engineRef.current?.updateWebcamLayout(corner, webcamSizePct, bakeBubbleInVideo);
                  }}
                >
                  <option value="bottom-left">Corner: Bottom Left</option>
                  <option value="bottom-right">Corner: Bottom Right</option>
                  <option value="top-left">Corner: Top Left</option>
                  <option value="top-right">Corner: Top Right</option>
                </select>
              </>
            )}
          </div>

          <div className="row">
            {status === 'recording' ? (
              <button className="btn btn-danger" onClick={() => void handleStop()}>
                ■ Stop &amp; Copy Instant Link
              </button>
            ) : status === 'finalizing' ? (
              <button className="btn" disabled>
                Finalizing HLS Playlist…
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => void handleStart()}>
                ● Start Recording
              </button>
            )}
          </div>
        </div>

        {(status === 'recording' || status === 'finalizing') && (
          <div
            className="row"
            style={{
              marginTop: 14,
              paddingTop: 12,
              borderTop: '1px solid var(--border)',
              justifyContent: 'space-between',
            }}
          >
            <div className="muted">
              Live R2 Stream: <strong>{telemetry.segmentsUploaded}</strong> /{' '}
              {telemetry.segmentsCreated} segments uploaded · {formatMb(telemetry.bytesUploaded)}
              {telemetry.inFlight > 0 ? ' · uploading…' : ' · synced'}
            </div>
            {telemetry.lastError && (
              <span className="badge warn">{telemetry.lastError}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
