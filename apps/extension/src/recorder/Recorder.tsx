import React, { useEffect, useRef, useState } from 'react';
import type { ExtensionSettings, VideoMeta } from '@youcap/shared';
import type { WebcamCorner } from '../lib/compositor';
import { LiveHlsUploader, type UploadTelemetry } from '../lib/hls-uploader';
import { OpfsSessionStore, type OpfsSessionManifest } from '../lib/opfs';
import { openFloatingBubble, type FloatingBubbleHandle } from '../lib/pip-bubble';
import { LiveRecorderEngine } from '../lib/recorder-engine';
import { loadSettings } from '../lib/storage';

type RecorderStatus = 'idle' | 'countdown' | 'recording' | 'finalizing' | 'done';
const CORNERS: WebcamCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];

export function Recorder() {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [isPaused, setIsPaused] = useState(false);
  const [countdownNum, setCountdownNum] = useState(0);
  const [useCountdown, setUseCountdown] = useState(true);

  const [title, setTitle] = useState('');
  const [quality, setQuality] = useState<'1080p' | '720p'>('1080p');
  const [fps, setFps] = useState<30 | 60>(30);
  const [includeCamera, setIncludeCamera] = useState(true);
  const [includeMic, setIncludeMic] = useState(true);
  const [floatingBubble, setFloatingBubble] = useState(true);
  const [bakeBubbleInVideo, setBakeBubbleInVideo] = useState(true);
  const [webcamCorner, setWebcamCorner] = useState<WebcamCorner>('bottom-left');
  const [webcamSizePct, setWebcamSizePct] = useState(18);
  const [capturedSurface, setCapturedSurface] = useState<string | undefined>(undefined);

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [selectedMicId, setSelectedMicId] = useState('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);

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
  const pausedRef = useRef(false);
  const stoppingRef = useRef(false);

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

  // Accidental tab-close protection while actively recording or finalizing
  useEffect(() => {
    if (status !== 'recording' && status !== 'countdown' && status !== 'finalizing') return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [status]);

  // Live circular webcam preview while idle
  useEffect(() => {
    if (status === 'countdown' || status === 'recording' || status === 'finalizing') return;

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

  // Live microphone audio meter while idle so users never accidentally record muted
  useEffect(() => {
    if (!includeMic || status === 'countdown' || status === 'recording' || status === 'finalizing') {
      setMicLevel(0);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let intervalId: number | null = null;

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...(selectedMicId ? { deviceId: { exact: selectedMicId } } : {}),
            echoCancellation: true,
            noiseSuppression: true,
          },
          video: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        setMicError(null);
        ctx = new AudioContext();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        intervalId = window.setInterval(() => {
          analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const norm = (data[i]! - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / data.length);
          setMicLevel(Math.min(100, Math.round(rms * 320)));
        }, 70);
      } catch (err) {
        if (!cancelled) {
          setMicError(err instanceof Error ? err.message : 'Mic unavailable');
          setMicLevel(0);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (intervalId !== null) clearInterval(intervalId);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close().catch(() => {});
    };
  }, [includeMic, selectedMicId, status]);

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
    window.addEventListener('youcap-stream-ended', onStreamEnded);
    return () => window.removeEventListener('youcap-stream-ended', onStreamEnded);
  }, [status]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleTogglePause = () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (pausedRef.current) {
      engine.resume();
      pausedRef.current = false;
      setIsPaused(false);
      pipHandleRef.current?.setPaused(false);
    } else {
      engine.pause();
      pausedRef.current = true;
      setIsPaused(true);
      pipHandleRef.current?.setPaused(true);
    }
  };

  const handleDiscard = async () => {
    if (stoppingRef.current) return;
    const engine = engineRef.current;
    if (!engine) return;
    engineRef.current = null;
    pausedRef.current = false;
    stoppingRef.current = false;
    setIsPaused(false);
    setCountdownNum(0);
    pipHandleRef.current?.close();
    pipHandleRef.current = null;
    canvasHostRef.current?.replaceChildren();
    setStatus('idle');
    setCapturedSurface(undefined);
    try {
      await engine.discard();
    } catch {
      // Ignore cleanup errors
    }
  };

  const handleStart = async () => {
    if (!settings?.storage) {
      void chrome.runtime.openOptionsPage();
      return;
    }

    setError(null);
    setResult(null);
    setElapsedSec(0);
    setIsPaused(false);
    pausedRef.current = false;
    stoppingRef.current = false;
    setCapturedSurface(undefined);

    let pipHandle: FloatingBubbleHandle | null = null;
    if (floatingBubble) {
      pipHandle = await openFloatingBubble({
        cameraStream: includeCamera ? previewCamStreamRef.current : null,
        onStop: () => void handleStop(),
        onTogglePause: () => handleTogglePause(),
        onDiscard: () => void handleDiscard(),
      });
      pipHandleRef.current = pipHandle;
    }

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
        countdownSec: useCountdown ? 3 : 0,
        onCountdown: (rem) => {
          setCountdownNum(rem);
          pipHandleRef.current?.setCountdown(rem);
          if (rem > 0) setStatus('countdown');
        },
        onDisplaySurface: (surface) => setCapturedSurface(surface),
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
      setCountdownNum(0);
      setStatus('idle');
      setError(err instanceof Error ? err.message : 'Failed to start recording');
    }
  };

  const handleStop = async () => {
    if (stoppingRef.current) return;
    const engine = engineRef.current;
    if (!engine) return;
    stoppingRef.current = true;
    setStatus('finalizing');
    pausedRef.current = false;
    setIsPaused(false);
    try {
      const meta = await engine.stop();
      engineRef.current = null;
      pipHandleRef.current?.close();
      pipHandleRef.current = null;
      canvasHostRef.current?.replaceChildren();
      setCapturedSurface(undefined);
      setResult(meta);
      setStatus('done');
      const shareUrl = meta.shareUrl ?? meta.manifestUrl;
      await navigator.clipboard.writeText(shareUrl).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      engineRef.current = null;
      pipHandleRef.current?.close();
      pipHandleRef.current = null;
      setError(err instanceof Error ? err.message : 'Failed to finalize recording');
      setStatus('idle');
      void OpfsSessionStore.listRecoverableSessions().then(setRecoverable);
    } finally {
      stoppingRef.current = false;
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
  const isBusy = status === 'countdown' || status === 'recording' || status === 'finalizing';
  const showDoubleBubbleHint =
    status === 'recording' &&
    capturedSurface === 'monitor' &&
    floatingBubble &&
    includeCamera &&
    bakeBubbleInVideo;

  return (
    <div className="app-shell">
      {/* Left Studio Controls Sidebar */}
      <aside className="nav-sidebar nav-sidebar-wide">
        <div className="sidebar-header">
          <div className="row" style={{ gap: 8 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" style={{ color: 'var(--accent)' }}>
              <circle cx="12" cy="12" r="5" fill="currentColor" />
              <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2" strokeOpacity="0.6" />
            </svg>
            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>YouCap Studio</span>
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 500 }}>
                by Acumo AI
              </span>
            </div>
          </div>
          {status === 'recording' ? (
            <span className={`tag ${isPaused ? 'tag-warn' : 'tag-rec'} mono`}>
              <span className="dot" />
              {isPaused ? 'PAUSED' : formatTimer(elapsedSec)}
            </span>
          ) : (
            <span className="tag">HLS</span>
          )}
        </div>

        <div className="sidebar-scroll">
          <div className="nav-group" style={{ gap: 10 }}>
            <div className="nav-group-label">Capture</div>
            <div className="side-field">
              <label>Recording Title</label>
              <input
                className="input"
                disabled={isBusy}
                placeholder="e.g. API walkthrough"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="side-field">
              <label>Encoding</label>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div className="seg-group">
                  {(['1080p', '720p'] as const).map((q) => (
                    <button
                      key={q}
                      type="button"
                      className={`seg-item ${quality === q ? 'active' : ''}`}
                      disabled={isBusy}
                      onClick={() => setQuality(q)}
                    >
                      {q}
                    </button>
                  ))}
                </div>
                <div className="seg-group">
                  {([30, 60] as const).map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      className={`seg-item ${fps === rate ? 'active' : ''}`}
                      disabled={isBusy}
                      onClick={() => setFps(rate)}
                    >
                      {rate}fps
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div
              className="side-toggle"
              onClick={() => !isBusy && setUseCountdown((v) => !v)}
            >
              <span>3-2-1 Countdown</span>
              <span className={`switch ${useCountdown ? 'checked' : ''}`} />
            </div>
          </div>

          <div className="nav-divider" />

          <div className="nav-group" style={{ gap: 8 }}>
            <div className="nav-group-label">Inputs</div>

            <div
              className="side-toggle"
              onClick={() => !isBusy && setIncludeCamera((v) => !v)}
            >
              <span>Camera</span>
              <span className={`switch ${includeCamera ? 'checked' : ''}`} />
            </div>
            {includeCamera && cameras.length > 0 && (
              <div className="side-field">
                <select
                  className="select"
                  disabled={isBusy}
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
            )}

            <div
              className="side-toggle"
              onClick={() => !isBusy && setIncludeMic((v) => !v)}
            >
              <span>Microphone</span>
              <span className={`switch ${includeMic ? 'checked' : ''}`} />
            </div>
            {includeMic && (
              <div className="side-field">
                {mics.length > 0 && (
                  <select
                    className="select"
                    disabled={isBusy}
                    value={selectedMicId}
                    onChange={(e) => setSelectedMicId(e.target.value)}
                  >
                    {mics.map((m, i) => (
                      <option key={m.deviceId || i} value={m.deviceId}>
                        {m.label || `Microphone ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}
                {!isBusy && (
                  <>
                    <div className="mic-meter-track" title="Live mic input level">
                      <div
                        className="mic-meter-fill"
                        style={{ width: `${micLevel}%` }}
                      />
                    </div>
                    <div style={{ fontSize: 11, color: micError ? '#f87171' : 'var(--text-muted)' }}>
                      {micError
                        ? `Mic error: ${micError}`
                        : micLevel > 4
                          ? 'Mic signal detected'
                          : 'Speak to check mic level'}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="nav-divider" />

          <div className="nav-group" style={{ gap: 6 }}>
            <div className="nav-group-label">Webcam Overlay</div>

            <div
              className="side-toggle"
              onClick={() => !isBusy && setFloatingBubble((v) => !v)}
            >
              <span>Floating PiP Window</span>
              <span className={`switch ${floatingBubble ? 'checked' : ''}`} />
            </div>

            {includeCamera && (
              <>
                <div
                  className="side-toggle"
                  onClick={() => {
                    const next = !bakeBubbleInVideo;
                    setBakeBubbleInVideo(next);
                    engineRef.current?.updateWebcamLayout(webcamCorner, webcamSizePct, next);
                  }}
                >
                  <span>Bake Circle in Video</span>
                  <span className={`switch ${bakeBubbleInVideo ? 'checked' : ''}`} />
                </div>

                <div className="side-toggle" style={{ cursor: 'default' }}>
                  <span>Bubble Corner</span>
                  <div className="corner-grid">
                    {CORNERS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`corner-cell ${webcamCorner === c ? 'active' : ''}`}
                        title={c}
                        onClick={() => {
                          setWebcamCorner(c);
                          engineRef.current?.updateWebcamLayout(c, webcamSizePct, bakeBubbleInVideo);
                        }}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div style={{ padding: '10px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 2 }}>
          <button
            className="nav-item"
            onClick={() => void chrome.tabs.create({ url: chrome.runtime.getURL('options.html#library') })}
          >
            <span>Video Library</span>
            <span style={{ color: 'var(--text-muted)' }}>↗</span>
          </button>
          <button
            className="nav-item"
            onClick={() => void chrome.runtime.openOptionsPage()}
          >
            <span>Storage Settings</span>
            <span style={{ color: 'var(--text-muted)' }}>↗</span>
          </button>
          <a
            className="nav-item"
            href="https://acumoai.com"
            target="_blank"
            rel="noopener noreferrer"
            style={{ textDecoration: 'none', color: 'var(--text-muted)', fontSize: 12 }}
          >
            <span>Built by Acumo AI</span>
            <span>↗</span>
          </a>
        </div>
      </aside>

      {/* Main Studio Workspace */}
      <div className="main-pane">
        <header className="top-bar">
          <div className="breadcrumbs">
            <span>YouCap</span>
            <span className="crumb-sep">/</span>
            <span>{settings?.storage?.bucket || 'no-bucket'}</span>
            <span className="crumb-sep">/</span>
            <span className="crumb-current">{title.trim() || 'New Recording'}</span>
          </div>

          <div className="row">
            {status === 'recording' ? (
              <>
                <button className="btn" onClick={handleTogglePause}>
                  {isPaused ? '▶ Resume' : '❚❚ Pause'}
                </button>
                <button
                  className="btn"
                  title="Discard recording and clean up uploaded chunks"
                  onClick={() => void handleDiscard()}
                >
                  Discard
                </button>
                <button className="btn btn-danger" onClick={() => void handleStop()}>
                  ■ Stop &amp; Copy Link
                </button>
              </>
            ) : status === 'countdown' ? (
              <button className="btn" disabled>
                Starting in {countdownNum}…
              </button>
            ) : status === 'finalizing' ? (
              <button className="btn" disabled>
                Finalizing…
              </button>
            ) : (
              <>
                {settings?.storage ? (
                  <span className="tag tag-accent">
                    <span className="dot" />
                    {settings.storage.provider.toUpperCase()} Ready
                  </span>
                ) : (
                  <button className="btn btn-sm" onClick={() => void chrome.runtime.openOptionsPage()}>
                    Connect Bucket
                  </button>
                )}
                <button className="btn btn-primary" onClick={() => void handleStart()}>
                  ● Start Recording
                </button>
              </>
            )}
          </div>
        </header>

        <main className="content-scroll">
          <div className="content-inner-wide">
            {recoverable.length > 0 && status === 'idle' && (
              <div className="panel" style={{ marginBottom: 18 }}>
                <div className="panel-body" style={{ padding: 14 }}>
                  <div className="callout callout-warn">
                    <div>
                      <div className="callout-title">Interrupted recording found in local OPFS buffer</div>
                      <div className="callout-sub">
                        {recoverable[0]!.title} · {recoverable[0]!.segments.length} segments buffered
                      </div>
                    </div>
                    <div className="row">
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={recoveringId === recoverable[0]!.videoId}
                        onClick={() => void handleRecover(recoverable[0]!)}
                      >
                        {recoveringId === recoverable[0]!.videoId ? 'Publishing…' : 'Recover & Publish'}
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() => void handleDiscardRecovery(recoverable[0]!.videoId)}
                      >
                        Discard
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {showDoubleBubbleHint && (
              <div className="callout callout-warn" style={{ marginBottom: 14 }}>
                <div>
                  <div className="callout-title">Full-screen capture + Floating PiP both active</div>
                  <div className="callout-sub">
                    If your Floating PiP window is on this same monitor, disable Bake Circle to avoid two overlapping webcam bubbles.
                  </div>
                </div>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    setBakeBubbleInVideo(false);
                    engineRef.current?.updateWebcamLayout(webcamCorner, webcamSizePct, false);
                  }}
                >
                  Hide Baked Circle
                </button>
              </div>
            )}

            {status === 'done' && result && (
              <div className="panel" style={{ marginBottom: 18 }}>
                <div className="panel-body" style={{ padding: 16 }}>
                  <div className="callout callout-success" style={{ marginBottom: 12 }}>
                    <div>
                      <div className="callout-title">Published to {settings?.storage?.bucket}</div>
                      <div className="callout-sub mono">
                        {formatTimer(result.durationSec)} · {result.segmentCount} HLS segments · Link copied to clipboard
                      </div>
                    </div>
                    <button
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        setResult(null);
                        setStatus('idle');
                      }}
                    >
                      Dismiss
                    </button>
                  </div>
                  <div className="input-group">
                    <input
                      className="input input-mono"
                      readOnly
                      value={result.shareUrl ?? result.manifestUrl}
                    />
                    <button
                      className="btn btn-primary"
                      onClick={() => {
                        void navigator.clipboard.writeText(result.shareUrl ?? result.manifestUrl);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1600);
                      }}
                    >
                      {copied ? 'Copied ✓' : 'Copy Link'}
                    </button>
                    <button
                      className="btn"
                      onClick={() =>
                        void chrome.tabs.create({ url: result.shareUrl ?? result.manifestUrl })
                      }
                    >
                      Open Watch Page ↗
                    </button>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="callout callout-danger" style={{ marginBottom: 18 }}>
                <div>
                  <div className="callout-title">Recording Error</div>
                  <div className="callout-sub">{error}</div>
                </div>
              </div>
            )}

            {/* 16:9 Stage + Attached Telemetry Bar */}
            <div className={`stage-frame stage-attached ${status === 'recording' ? 'is-recording' : ''}`}>
              {status === 'countdown' && countdownNum > 0 && (
                <div className="stage-countdown">
                  <div className="stage-countdown-num">{countdownNum}</div>
                  <div className="muted">Switch to your app — recording starts in {countdownNum}s</div>
                </div>
              )}

              <div
                ref={canvasHostRef}
                style={{
                  width: '100%',
                  height: '100%',
                  display: isBusy ? 'flex' : 'none',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              />

              {!isBusy && (
                <div style={{ textAlign: 'center', padding: 28, maxWidth: 440 }}>
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
                    {status === 'done' ? 'Ready for another take' : 'Live HLS Capture Ready'}
                  </div>
                  <div className="muted">
                    Verify your camera preview and mic level on the left, then click{' '}
                    <strong>Start Recording</strong>. 4-second segments stream directly to R2.
                  </div>
                  {cameraError && includeCamera && (
                    <div style={{ marginTop: 12 }}>
                      <span className="tag tag-warn">Camera: {cameraError}</span>
                    </div>
                  )}
                </div>
              )}

              {includeCamera && !isBusy && (
                <div
                  style={{
                    position: 'absolute',
                    width: 112,
                    height: 112,
                    borderRadius: '50%',
                    overflow: 'hidden',
                    border: '2px solid rgba(255,255,255,0.85)',
                    background: '#161616',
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

            <div className="stage-bar">
              <div className="row mono" style={{ fontSize: 11.5 }}>
                <span>{quality} · {fps}fps</span>
                <span style={{ color: 'var(--border-strong)' }}>|</span>
                <span>
                  Stream: {telemetry.segmentsUploaded}/{telemetry.segmentsCreated} segments
                </span>
                <span style={{ color: 'var(--border-strong)' }}>|</span>
                <span>{formatMb(telemetry.bytesUploaded)} uploaded</span>
              </div>
              <div>
                {telemetry.lastError ? (
                  <span className="tag tag-warn">{telemetry.lastError}</span>
                ) : status === 'recording' ? (
                  <span className={`tag ${isPaused ? 'tag-warn' : 'tag-rec'} mono`}>
                    <span className="dot" />
                    {isPaused ? `PAUSED ${formatTimer(elapsedSec)}` : `REC ${formatTimer(elapsedSec)}`}
                  </span>
                ) : (
                  <span className="muted" style={{ fontSize: 11.5 }}>
                    OPFS buffer idle
                  </span>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
