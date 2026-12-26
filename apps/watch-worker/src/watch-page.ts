import { escapeHtml } from './security';

export interface WatchPageData {
  shortId: string;
  title: string;
  manifestUrl: string;
  thumbnailUrl: string | null;
  durationSec: number;
  createdAt: string;
  canonicalUrl: string;
}

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function renderWatchPage(data: WatchPageData): string {
  const safeTitle = escapeHtml(data.title);
  const safeManifest = escapeHtml(data.manifestUrl);
  const safeThumb = data.thumbnailUrl ? escapeHtml(data.thumbnailUrl) : '';
  const safeCanonical = escapeHtml(data.canonicalUrl);
  const durationLabel = formatDuration(data.durationSec);
  const createdLabel = escapeHtml(new Date(data.createdAt).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }));

  // Safely embed manifest URL in inline script via JSON.stringify with < escaped
  const scriptManifestJson = JSON.stringify(data.manifestUrl).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — OpenReel</title>
  <meta name="description" content="Watch ${safeTitle} (${durationLabel}) — hosted directly from creator-owned storage via OpenReel." />
  <link rel="canonical" href="${safeCanonical}" />

  <meta property="og:type" content="video.other" />
  <meta property="og:title" content="${safeTitle}" />
  <meta property="og:description" content="Duration ${durationLabel} · Instant BYOS playback via OpenReel" />
  <meta property="og:url" content="${safeCanonical}" />
  ${safeThumb ? `<meta property="og:image" content="${safeThumb}" />` : ''}

  <meta name="twitter:card" content="${safeThumb ? 'summary_large_image' : 'summary'}" />
  <meta name="twitter:title" content="${safeTitle}" />
  <meta name="twitter:description" content="Duration ${durationLabel} · OpenReel" />
  ${safeThumb ? `<meta name="twitter:image" content="${safeThumb}" />` : ''}

  <style>
    :root {
      color-scheme: dark;
      --bg: #09090b;
      --surface: #121216;
      --border: #27272f;
      --text: #f4f4f5;
      --muted: #a1a1aa;
      --accent: #f97316;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif;
    }
    .wrap {
      max-width: 1080px;
      margin: 0 auto;
      padding: 20px 20px 48px;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 16px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-weight: 700;
      color: var(--text);
      text-decoration: none;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--accent);
      box-shadow: 0 0 12px var(--accent);
    }
    .player-shell {
      position: relative;
      width: 100%;
      aspect-ratio: 16 / 9;
      background: #000;
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }
    video {
      width: 100%;
      height: 100%;
      display: block;
      background: #000;
    }
    .meta-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin-top: 16px;
      padding: 16px;
      border-radius: 12px;
      background: var(--surface);
      border: 1px solid var(--border);
    }
    h1 {
      margin: 0 0 4px;
      font-size: 20px;
      letter-spacing: -0.02em;
    }
    .sub {
      color: var(--muted);
      font-size: 13px;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .btn {
      padding: 7px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: #1a1a22;
      color: var(--text);
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
    }
    .btn:hover { border-color: #3f3f4c; background: #23232e; }
    .btn.active { border-color: var(--accent); color: var(--accent); }
    .hint {
      margin-top: 12px;
      font-size: 12px;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="topbar">
      <a class="brand" href="/"><span class="dot"></span>OpenReel</a>
      <span class="sub">Zero-bloat BYOS playback</span>
    </div>

    <div class="player-shell">
      <video id="video" controls playsinline preload="metadata" ${safeThumb ? `poster="${safeThumb}"` : ''}></video>
    </div>

    <div class="meta-bar">
      <div>
        <h1>${safeTitle}</h1>
        <div class="sub">${durationLabel} · Recorded ${createdLabel}</div>
      </div>
      <div class="controls">
        <button class="btn speed-btn active" data-rate="1">1x</button>
        <button class="btn speed-btn" data-rate="1.25">1.25x</button>
        <button class="btn speed-btn" data-rate="1.5">1.5x</button>
        <button class="btn speed-btn" data-rate="2">2x</button>
        <button class="btn" id="copyBtn">Copy Link</button>
        <a class="btn" href="${safeManifest}" target="_blank" rel="noopener">HLS Manifest ↗</a>
      </div>
    </div>

    <div class="hint" id="playerStatus">
      Shortcuts: <strong>Space</strong> play/pause · <strong>J / L</strong> -/+5s · <strong>F</strong> fullscreen · <strong>1–4</strong> speed
    </div>
  </div>

  <script src="https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js" crossorigin="anonymous"></script>
  <script>
    (function () {
      const manifestUrl = ${scriptManifestJson};
      const video = document.getElementById('video');
      const statusEl = document.getElementById('playerStatus');
      const speedButtons = Array.from(document.querySelectorAll('.speed-btn'));

      if (window.Hls && window.Hls.isSupported()) {
        const hls = new window.Hls({
          lowLatencyMode: false,
          backBufferLength: 90,
          startPosition: 0,
        });
        hls.on(window.Hls.Events.MEDIA_ATTACHED, () => {
          hls.loadSource(manifestUrl);
        });
        hls.on(window.Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) {
            if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
            } else if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
              statusEl.textContent = 'Stream load error (' + data.details + ') — retrying…';
              hls.startLoad();
            } else {
              statusEl.textContent = 'Playback error: ' + data.details;
              hls.destroy();
            }
          }
        });
        hls.attachMedia(video);
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = manifestUrl;
      } else {
        video.src = manifestUrl;
      }

      function setSpeed(rate) {
        video.playbackRate = rate;
        speedButtons.forEach((btn) => {
          btn.classList.toggle('active', Number(btn.dataset.rate) === rate);
        });
      }

      speedButtons.forEach((btn) => {
        btn.addEventListener('click', () => setSpeed(Number(btn.dataset.rate)));
      });

      const copyBtn = document.getElementById('copyBtn');
      copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(window.location.href).then(() => {
          copyBtn.textContent = 'Copied ✓';
          setTimeout(() => (copyBtn.textContent = 'Copy Link'), 1500);
        });
      });

      document.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
        if (e.code === 'Space') { e.preventDefault(); video.paused ? video.play() : video.pause(); }
        if (e.key === 'j' || e.key === 'J') { video.currentTime = Math.max(0, video.currentTime - 5); }
        if (e.key === 'l' || e.key === 'L') { video.currentTime = Math.min(video.duration || 0, video.currentTime + 5); }
        if (e.key === 'f' || e.key === 'F') {
          if (document.fullscreenElement) document.exitFullscreen();
          else video.requestFullscreen().catch(() => {});
        }
        if (e.key === '1') setSpeed(1);
        if (e.key === '2') setSpeed(1.25);
        if (e.key === '3') setSpeed(1.5);
        if (e.key === '4') setSpeed(2);
      });
    })();
  </script>
</body>
</html>`;
}

export function renderLandingPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>OpenReel — BYOS Screen Recorder Watch Service</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #09090b; color: #f4f4f5; font-family: system-ui, sans-serif; }
    .box { max-width: 540px; padding: 32px; border-radius: 14px; background: #121216; border: 1px solid #27272f; }
    h1 { margin-top: 0; font-size: 24px; }
    p { color: #a1a1aa; line-height: 1.6; }
    code { background: #1a1a22; padding: 2px 6px; border-radius: 4px; color: #fb923c; }
  </style>
</head>
<body>
  <div class="box">
    <h1>OpenReel Watch Service</h1>
    <p>Lightweight edge watch pages &amp; short links for OpenReel BYOS recordings. Video bytes stream directly from each creator's own Cloudflare R2 or S3 bucket — zero video files are stored here.</p>
    <p>Configure this URL inside the OpenReel Chrome Extension under <code>Storage Setup → Hosted Watch Page</code>.</p>
  </div>
</body>
</html>`;
}
