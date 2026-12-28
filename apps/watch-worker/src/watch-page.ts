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

const LOGO_SVG = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" style="color:#3ecf8e" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor"/><circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-width="2" stroke-opacity="0.6"/></svg>`;

export function renderWatchPage(data: WatchPageData): string {
  const safeTitle = escapeHtml(data.title);
  const safeManifest = escapeHtml(data.manifestUrl);
  const safeThumb = data.thumbnailUrl ? escapeHtml(data.thumbnailUrl) : '';
  const safeCanonical = escapeHtml(data.canonicalUrl);
  const durationLabel = formatDuration(data.durationSec);
  const createdLabel = escapeHtml(
    new Date(data.createdAt).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  );

  let storageHost = 'creator-bucket';
  try {
    storageHost = escapeHtml(new URL(data.manifestUrl).hostname);
  } catch {
    // Keep default label
  }

  const scriptManifestJson = JSON.stringify(data.manifestUrl).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — YouCap</title>
  <meta name="description" content="Watch ${safeTitle} (${durationLabel}) — streamed directly from creator-owned storage via YouCap." />
  <link rel="canonical" href="${safeCanonical}" />

  <meta property="og:type" content="video.other" />
  <meta property="og:title" content="${safeTitle}" />
  <meta property="og:description" content="Duration ${durationLabel} · Direct BYOS HLS playback via YouCap" />
  <meta property="og:url" content="${safeCanonical}" />
  ${safeThumb ? `<meta property="og:image" content="${safeThumb}" />` : ''}

  <meta name="twitter:card" content="${safeThumb ? 'summary_large_image' : 'summary'}" />
  <meta name="twitter:title" content="${safeTitle}" />
  <meta name="twitter:description" content="Duration ${durationLabel} · YouCap" />
  ${safeThumb ? `<meta name="twitter:image" content="${safeThumb}" />` : ''}

  <style>
    :root {
      color-scheme: dark;
      --bg: #121212;
      --bg-bar: #161616;
      --surface: #1c1c1c;
      --surface-2: #222222;
      --input: #171717;
      --border: #2a2a2a;
      --border-strong: #383838;
      --text: #ededed;
      --secondary: #a0a0a0;
      --muted: #6e6e6e;
      --accent: #3ecf8e;
      --accent-bg: #1e4d37;
      --accent-bg-hover: #256145;
      --accent-border: #2e7d57;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--text);
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13.5px;
      -webkit-font-smoothing: antialiased;
    }
    .topbar {
      height: 48px;
      padding: 0 20px;
      background: var(--bg-bar);
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .crumbs {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      color: var(--secondary);
      font-size: 13px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: var(--text);
      font-weight: 600;
      text-decoration: none;
    }
    .sep { color: var(--muted); }
    .crumb-title {
      color: var(--text);
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .wrap {
      max-width: 1060px;
      margin: 0 auto;
      padding: 28px 24px 64px;
    }
    .player-panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow: hidden;
    }
    .player-stage {
      width: 100%;
      aspect-ratio: 16 / 9;
      background: #0a0a0a;
    }
    video {
      width: 100%;
      height: 100%;
      display: block;
      background: #0a0a0a;
    }
    .meta-strip {
      padding: 16px 20px;
      border-top: 1px solid var(--border);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    h1 {
      margin: 0 0 4px;
      font-size: 17px;
      font-weight: 600;
      letter-spacing: -0.015em;
    }
    .sub {
      color: var(--secondary);
      font-size: 12.5px;
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .seg-group {
      display: inline-flex;
      border: 1px solid var(--border-strong);
      border-radius: 6px;
      background: var(--input);
      overflow: hidden;
    }
    .speed-btn {
      border: none;
      border-right: 1px solid var(--border);
      background: transparent;
      color: var(--secondary);
      padding: 6px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .speed-btn:last-child { border-right: none; }
    .speed-btn:hover { color: var(--text); background: #242424; }
    .speed-btn.active { background: var(--surface-2); color: var(--text); }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 30px;
      padding: 0 12px;
      border-radius: 6px;
      border: 1px solid var(--border-strong);
      background: var(--surface-2);
      color: var(--text);
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      text-decoration: none;
    }
    .btn:hover { background: #2c2c2c; border-color: #4a4a4a; }
    .btn-primary {
      background: var(--accent-bg);
      border-color: var(--accent-border);
      color: #ecfdf5;
    }
    .btn-primary:hover {
      background: var(--accent-bg-hover);
      border-color: var(--accent);
    }
    .tag {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 8px;
      border-radius: 999px;
      border: 1px solid var(--accent-border);
      background: rgba(62, 207, 142, 0.1);
      color: var(--accent);
      font-size: 11px;
      font-weight: 500;
    }
    .footer-bar {
      padding: 10px 20px;
      border-top: 1px solid var(--border);
      background: rgba(0, 0, 0, 0.16);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 12px;
      color: var(--muted);
    }
    kbd {
      display: inline-block;
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--surface-2);
      border: 1px solid var(--border-strong);
      color: var(--secondary);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="crumbs">
      <a class="brand" href="/">${LOGO_SVG}<span>YouCap</span></a>
      <span class="sep">/</span>
      <span class="mono" style="font-size:12px;">${storageHost}</span>
      <span class="sep">/</span>
      <span class="crumb-title">${safeTitle}</span>
    </div>
    <div style="display:flex;align-items:center;gap:8px;">
      <span class="tag">BYOS HLS</span>
      <a class="btn" href="https://github.com/AcumoAI/YouCap" target="_blank" rel="noopener">GitHub ↗</a>
    </div>
  </header>

  <main class="wrap">
    <div class="player-panel">
      <div class="player-stage">
        <video id="video" controls playsinline preload="metadata" ${safeThumb ? `poster="${safeThumb}"` : ''}></video>
      </div>

      <div class="meta-strip">
        <div>
          <h1>${safeTitle}</h1>
          <div class="sub">
            <span class="mono">${durationLabel}</span>
            <span>·</span>
            <span>Recorded ${createdLabel}</span>
            <span>·</span>
            <span>Streamed directly from creator storage</span>
          </div>
        </div>

        <div class="controls">
          <div class="seg-group" role="group" aria-label="Playback speed">
            <button class="speed-btn active" data-rate="1">1x</button>
            <button class="speed-btn" data-rate="1.25">1.25x</button>
            <button class="speed-btn" data-rate="1.5">1.5x</button>
            <button class="speed-btn" data-rate="2">2x</button>
          </div>
          <button class="btn btn-primary" id="copyBtn">Copy Link</button>
          <button class="btn" id="copyTsBtn" title="Copy link starting at current timestamp">Copy @ time</button>
          <a class="btn" href="${safeManifest}" target="_blank" rel="noopener">HLS ↗</a>
        </div>
      </div>

      <div class="footer-bar">
        <div id="playerStatus">
          <kbd>Space</kbd> Play &nbsp; <kbd>J</kbd>/<kbd>L</kbd> ±5s &nbsp; <kbd>F</kbd> Fullscreen &nbsp; <kbd>1</kbd>–<kbd>4</kbd> Speed
        </div>
        <div>
          YouCap by <a href="https://acumoai.com" target="_blank" rel="noopener" style="color:var(--secondary);text-decoration:none;">Acumo AI</a> · Zero video bytes stored · <a href="/privacy" style="color:var(--secondary);text-decoration:none;">Privacy</a>
        </div>
      </div>
    </div>
  </main>

  <script src="https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js" crossorigin="anonymous"></script>
  <script>
    (function () {
      const manifestUrl = ${scriptManifestJson};
      const video = document.getElementById('video');
      const statusEl = document.getElementById('playerStatus');
      const speedButtons = Array.from(document.querySelectorAll('.speed-btn'));
      const params = new URLSearchParams(window.location.search);
      const rawStart = Number(params.get('t') || '0');
      const startSec = Number.isFinite(rawStart) && rawStart > 0 ? rawStart : 0;

      if (window.Hls && window.Hls.isSupported()) {
        const hls = new window.Hls({
          lowLatencyMode: false,
          backBufferLength: 90,
          startPosition: startSec,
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
        if (startSec > 0) {
          video.addEventListener('loadedmetadata', () => { video.currentTime = startSec; }, { once: true });
        }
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
        const cleanUrl = window.location.origin + window.location.pathname;
        navigator.clipboard.writeText(cleanUrl).then(() => {
          copyBtn.textContent = 'Copied ✓';
          setTimeout(() => (copyBtn.textContent = 'Copy Link'), 1500);
        });
      });

      const copyTsBtn = document.getElementById('copyTsBtn');
      copyTsBtn.addEventListener('click', () => {
        const sec = Math.floor(video.currentTime || 0);
        const tsUrl = window.location.origin + window.location.pathname + (sec > 0 ? '?t=' + sec : '');
        navigator.clipboard.writeText(tsUrl).then(() => {
          copyTsBtn.textContent = 'Copied @ ' + sec + 's ✓';
          setTimeout(() => (copyTsBtn.textContent = 'Copy @ time'), 1500);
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
  <title>YouCap — BYOS Screen Recorder</title>
  <meta name="description" content="Open-source Chrome extension that streams live HLS screen recordings directly to your own Cloudflare R2 or S3 bucket." />
  <style>
    :root {
      color-scheme: dark;
      --bg: #121212;
      --bg-bar: #161616;
      --surface: #1c1c1c;
      --surface-2: #222222;
      --border: #2a2a2a;
      --border-strong: #383838;
      --text: #ededed;
      --secondary: #a0a0a0;
      --muted: #6e6e6e;
      --accent: #3ecf8e;
      --accent-bg: #1e4d37;
      --accent-bg-hover: #256145;
      --accent-border: #2e7d57;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--text);
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 14px;
      -webkit-font-smoothing: antialiased;
    }
    .topbar {
      height: 52px;
      padding: 0 24px;
      background: var(--bg-bar);
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
      font-size: 14.5px;
      color: var(--text);
      text-decoration: none;
    }
    .wrap {
      max-width: 920px;
      margin: 0 auto;
      padding: 64px 24px 80px;
    }
    .tag {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      border: 1px solid var(--accent-border);
      background: rgba(62, 207, 142, 0.1);
      color: var(--accent);
      font-size: 11.5px;
      font-weight: 500;
      margin-bottom: 18px;
    }
    h1 {
      margin: 0 0 14px;
      font-size: clamp(32px, 5vw, 46px);
      font-weight: 700;
      letter-spacing: -0.03em;
      line-height: 1.1;
    }
    .lead {
      margin: 0 0 28px;
      max-width: 600px;
      font-size: 16px;
      line-height: 1.6;
      color: var(--secondary);
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 52px;
      flex-wrap: wrap;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 36px;
      padding: 0 16px;
      border-radius: 6px;
      border: 1px solid var(--border-strong);
      background: var(--surface-2);
      color: var(--text);
      font-size: 13px;
      font-weight: 500;
      text-decoration: none;
    }
    .btn:hover { background: #2c2c2c; }
    .btn-primary {
      background: var(--accent-bg);
      border-color: var(--accent-border);
      color: #ecfdf5;
    }
    .btn-primary:hover {
      background: var(--accent-bg-hover);
      border-color: var(--accent);
    }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow: hidden;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
    }
    .cell {
      padding: 22px;
      border-right: 1px solid var(--border);
    }
    .cell:last-child { border-right: none; }
    .kicker {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: var(--accent);
      margin-bottom: 8px;
    }
    .cell h3 {
      margin: 0 0 6px;
      font-size: 14.5px;
      font-weight: 600;
    }
    .cell p {
      margin: 0;
      font-size: 13px;
      line-height: 1.55;
      color: var(--secondary);
    }
    @media (max-width: 720px) {
      .grid { grid-template-columns: 1fr; }
      .cell { border-right: none; border-bottom: 1px solid var(--border); }
      .cell:last-child { border-bottom: none; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <a class="brand" href="/">${LOGO_SVG}<span>YouCap</span><span style="font-size:11.5px;font-weight:400;color:var(--muted);margin-left:2px;">by Acumo AI</span></a>
    <div style="display:flex;align-items:center;gap:8px;">
      <a class="btn" style="height:30px;padding:0 12px;font-size:12.5px;" href="https://acumoai.com" target="_blank" rel="noopener">Acumo AI</a>
      <a class="btn" style="height:30px;padding:0 12px;font-size:12.5px;" href="/privacy">Privacy</a>
      <a class="btn" style="height:30px;padding:0 12px;font-size:12.5px;" href="https://github.com/AcumoAI/YouCap" target="_blank" rel="noopener">GitHub ↗</a>
    </div>
  </header>

  <main class="wrap">
    <div class="tag">Open Source by Acumo AI · Bring Your Own Storage</div>
    <h1>Screen recording without the Loom tax.</h1>
    <p class="lead">
      Stream live 4-second HLS segments directly from Chrome to your own Cloudflare R2 or S3 bucket.
      Instant shareable links, zero storage limits, and zero video bytes stored on this watch service.
    </p>
    <div class="actions">
      <a class="btn btn-primary" href="https://github.com/AcumoAI/YouCap" target="_blank" rel="noopener">Get YouCap on GitHub</a>
      <span class="btn" style="cursor:default;color:var(--secondary);">Cloudflare R2 · AWS S3 · Backblaze B2</span>
    </div>

    <div class="panel">
      <div class="grid">
        <div class="cell">
          <div class="kicker">01 / LIVE HLS</div>
          <h3>Ready in under 1 second</h3>
          <p>WebCodecs H.264/AAC encodes and uploads 4s CMAF segments while you record. Hit Stop and paste your link immediately.</p>
        </div>
        <div class="cell">
          <div class="kicker">02 / PURE BYOS</div>
          <h3>Your keys never leave Chrome</h3>
          <p>Credentials stay in local browser storage and sign requests directly via AWS SigV4. Your bucket is your library.</p>
        </div>
        <div class="cell">
          <div class="kicker">03 / RESILIENT</div>
          <h3>Crash-safe OPFS buffer</h3>
          <p>Segments buffer locally in OPFS with automatic retries, so Wi-Fi drops or closed tabs never lose a take.</p>
        </div>
      </div>
    </div>

    <footer style="margin-top:36px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;font-size:12.5px;color:var(--muted);">
      <div>
        Built by <a href="https://acumoai.com" target="_blank" rel="noopener" style="color:var(--secondary);text-decoration:none;font-weight:500;">Acumo AI</a> — Engineering infrastructure for the ambitious.
      </div>
      <div style="display:flex;gap:14px;">
        <a href="https://acumoai.com" target="_blank" rel="noopener" style="color:var(--muted);text-decoration:none;">acumoai.com</a>
        <a href="/privacy" style="color:var(--muted);text-decoration:none;">Privacy</a>
        <a href="mailto:hello@acumoai.com" style="color:var(--muted);text-decoration:none;">hello@acumoai.com</a>
      </div>
    </footer>
  </main>
</body>
</html>`;
}

export function renderPrivacyPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Privacy Policy — YouCap</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #121212;
      --bg-bar: #161616;
      --surface: #1c1c1c;
      --border: #2a2a2a;
      --text: #ededed;
      --secondary: #a0a0a0;
      --accent: #3ecf8e;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--text);
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 14px;
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
    }
    .topbar {
      height: 52px;
      padding: 0 24px;
      background: var(--bg-bar);
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
      color: var(--text);
      text-decoration: none;
    }
    .wrap {
      max-width: 760px;
      margin: 0 auto;
      padding: 40px 24px 72px;
    }
    h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: -0.02em; }
    .updated { color: var(--secondary); font-size: 12.5px; margin-bottom: 24px; }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 24px 28px;
    }
    h2 { margin: 22px 0 8px; font-size: 16px; }
    h2:first-child { margin-top: 0; }
    p, li { color: var(--secondary); }
    strong { color: var(--text); }
    code {
      background: #141414;
      border: 1px solid var(--border);
      padding: 1px 5px;
      border-radius: 4px;
      font-size: 12.5px;
      color: var(--text);
    }
  </style>
</head>
<body>
  <header class="topbar">
    <a class="brand" href="/">${LOGO_SVG}<span>YouCap</span></a>
    <a href="/" style="color:var(--secondary);text-decoration:none;font-size:13px;">← Back</a>
  </header>
  <main class="wrap">
    <h1>Privacy Policy</h1>
    <div class="updated">Effective December 2026 · Published by Acumo AI (acumoai.com) · YouCap Chrome Extension &amp; Watch Service</div>
    <div class="panel">
      <h2>1. Bring Your Own Storage (Zero Video Hosting)</h2>
      <p>YouCap records screen, camera, and audio locally inside your browser using WebCodecs and uploads video segments <strong>directly to your own S3-compatible bucket</strong> (such as Cloudflare R2, AWS S3, or Backblaze B2). Video bytes are never transmitted to or stored on YouCap servers.</p>

      <h2>2. Local Credential Storage</h2>
      <p>Your storage endpoint, bucket name, Access Key ID, and Secret Access Key are stored exclusively in <code>chrome.storage.local</code> on your device. YouCap never transmits your storage credentials to any YouCap server or third party.</p>

      <h2>3. Optional Watch Service Metadata</h2>
      <p>If you enable the optional hosted Watch Service for short shareable links (<code>/v/&lt;id&gt;</code>), YouCap sends only the public HLS manifest URL, optional public thumbnail URL, video title, duration, and resolution. A per-video management secret is hashed (SHA-256) so only the creator can rename or delete the short link. You can disable the Watch Service at any time in <strong>Settings → Watch Service</strong>.</p>

      <h2>4. Camera, Microphone &amp; Screen Permissions</h2>
      <p>Camera, microphone, and screen capture are accessed strictly when you open YouCap Studio and explicitly grant browser permission. Temporary crash-recovery chunks are buffered in your browser's Origin Private File System (OPFS) and deleted automatically once uploaded or discarded.</p>

      <h2>5. Deletion &amp; Data Control</h2>
      <p>You can permanently delete any clip from <strong>Settings → Video Library</strong>, which removes all video files from your bucket and deletes the associated short link from the Watch Service database.</p>

      <h2>6. Publisher, Open Source &amp; Contact</h2>
      <p>YouCap is published and maintained by <strong>Acumo AI</strong> (<a href="https://acumoai.com" target="_blank" rel="noopener" style="color:var(--accent);">acumoai.com</a>) and is open source at <a href="https://github.com/AcumoAI/YouCap" target="_blank" rel="noopener" style="color:var(--accent);">github.com/AcumoAI/YouCap</a>. For privacy questions, security reports, or takedown requests, email <a href="mailto:hello@acumoai.com" style="color:var(--accent);">hello@acumoai.com</a> or open an issue in the repository.</p>
    </div>
  </main>
</body>
</html>`;
}
