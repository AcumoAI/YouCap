import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const rootDir = path.resolve(import.meta.dirname, '..');
const outDir = path.join(rootDir, 'store-assets');
fs.mkdirSync(outDir, { recursive: true });

const chromeCandidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(os.homedir(), 'AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'),
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const chromeBin = chromeCandidates.find((p) => fs.existsSync(p));
if (!chromeBin) {
  console.error('Could not find Chrome or Edge binary for headless screenshot capture.');
  process.exit(1);
}

const presenterPath = path.join(rootDir, 'scripts', 'assets', 'presenter.jpg');
const presenterDataUri = fs.existsSync(presenterPath)
  ? `data:image/jpeg;base64,${fs.readFileSync(presenterPath).toString('base64')}`
  : '';
const presenterImgTag = presenterDataUri
  ? `<img src="${presenterDataUri}" style="width:100%;height:100%;object-fit:cover;display:block;" />`
  : '';

const GRAIN_SVG = `
  <svg style="position:fixed;inset:0;width:100%;height:100%;opacity:0.14;pointer-events:none;mix-blend-mode:multiply;" xmlns="http://www.w3.org/2000/svg">
    <filter id="g">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch"/>
      <feColorMatrix type="saturate" values="0"/>
    </filter>
    <rect width="100%" height="100%" filter="url(#g)"/>
  </svg>
`;

const CROSSHAIRS = `
  <div style="position:absolute;top:18px;left:22px;font-family:Consolas,monospace;font-size:13px;color:rgba(17,19,21,0.28);z-index:2;">+</div>
  <div style="position:absolute;top:18px;right:22px;font-family:Consolas,monospace;font-size:13px;color:rgba(17,19,21,0.28);z-index:2;">+</div>
  <div style="position:absolute;bottom:16px;left:22px;font-family:Consolas,monospace;font-size:13px;color:rgba(17,19,21,0.28);z-index:2;">+</div>
  <div style="position:absolute;bottom:16px;right:22px;font-family:Consolas,monospace;font-size:13px;color:rgba(17,19,21,0.28);z-index:2;">+</div>
`;

const BASE_CSS = `
  :root {
    --paper: #f3f2ed;
    --paper-card: #faf9f6;
    --ink: #111315;
    --ink-2: #4b525a;
    --ink-3: #7c848d;
    --paper-border: rgba(17, 19, 21, 0.11);

    --dark-bg: #121212;
    --dark-bar: #161616;
    --dark-surface: #1c1c1c;
    --dark-surface-2: #232323;
    --dark-border: #2c2c2c;
    --dark-border-2: #3a3a3a;
    --dark-text: #f1f1f1;
    --dark-sec: #a0a0a0;
    --dark-muted: #6e6e6e;

    --emerald: #3ecf8e;
    --emerald-deep: #157a52;
    --emerald-bg: #1e4d37;
    --emerald-border: #2e7d57;
    --danger-bg: #4c1d20;
    --danger-border: #7f2b30;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    overflow: hidden;
    font-family: 'Segoe UI', Inter, -apple-system, BlinkMacSystemFont, sans-serif;
    -webkit-font-smoothing: antialiased;
    color: var(--ink);
  }
  .mono { font-family: Consolas, 'Cascadia Code', ui-monospace, monospace; font-variant-numeric: tabular-nums; }

  /* Signature Acumo AI Architectural Drafting Paper Canvas */
  .draft-canvas {
    position: relative;
    width: 1280px;
    height: 800px;
    background-color: var(--paper);
    background-image:
      radial-gradient(ellipse 60% 45% at 88% 8%, rgba(62, 207, 142, 0.18), transparent 65%),
      radial-gradient(ellipse 50% 45% at 10% 95%, rgba(17, 19, 21, 0.05), transparent 60%),
      linear-gradient(to right, rgba(17, 19, 21, 0.045) 1px, transparent 1px),
      linear-gradient(to bottom, rgba(17, 19, 21, 0.045) 1px, transparent 1px);
    background-size: 100% 100%, 100% 100%, 40px 40px, 40px 40px;
    padding: 40px 48px 36px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .slide-num {
    font-family: Consolas, monospace;
    font-size: 11.5px;
    font-weight: 700;
    color: var(--emerald-deep);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .h1 {
    font-size: 42px;
    font-weight: 700;
    letter-spacing: -0.04em;
    line-height: 1.06;
    color: var(--ink);
  }
  .lead {
    font-size: 16px;
    line-height: 1.5;
    color: var(--ink-2);
  }
  .spec-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 11px;
    border-radius: 6px;
    background: var(--paper-card);
    border: 1px solid var(--paper-border);
    font-size: 12px;
    font-weight: 600;
    color: var(--ink);
    box-shadow: 0 2px 6px rgba(17,19,21,0.04);
  }
  .spec-chip-dark {
    background: var(--ink);
    border-color: var(--ink);
    color: #f5f5f5;
  }

  /* Dark Matte YouCap Product Surface */
  .frame {
    background: var(--dark-bg);
    color: var(--dark-text);
    border: 1px solid #2b2b2b;
    border-radius: 12px;
    box-shadow:
      0 26px 64px -18px rgba(17, 19, 21, 0.36),
      0 8px 20px -8px rgba(17, 19, 21, 0.18);
    overflow: hidden;
  }
  .btn-d {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    height: 30px; padding: 0 11px; border-radius: 6px;
    border: 1px solid var(--dark-border-2); background: var(--dark-surface-2);
    color: var(--dark-text); font-size: 12px; font-weight: 500;
  }
  .btn-d-ok { background: var(--emerald-bg); border-color: var(--emerald-border); color: #ecfdf5; font-weight: 600; }
  .btn-d-red { background: var(--danger-bg); border-color: var(--danger-border); color: #fecaca; font-weight: 600; }
  .tag-d {
    display: inline-flex; align-items: center; gap: 5px;
    padding: 2px 8px; border-radius: 999px;
    border: 1px solid var(--dark-border-2); background: var(--dark-surface-2);
    color: var(--dark-sec); font-size: 11px; font-weight: 500;
  }
  .tag-d-ok { border-color: var(--emerald-border); background: rgba(62,207,142,0.12); color: var(--emerald); }
  .tag-d-rec { border-color: var(--danger-border); background: var(--danger-bg); color: #fca5a5; }
  .seg-d { display: inline-flex; border: 1px solid var(--dark-border-2); border-radius: 6px; background: #161616; overflow: hidden; }
  .seg-d span { padding: 4px 9px; font-size: 11.5px; color: var(--dark-sec); border-right: 1px solid var(--dark-border); }
  .seg-d span:last-child { border-right: none; }
  .seg-d span.active { background: var(--dark-surface-2); color: var(--dark-text); font-weight: 500; }
  .sw-d { width: 30px; height: 16px; border-radius: 999px; background: var(--emerald-bg); border: 1px solid var(--emerald-border); position: relative; }
  .sw-d::after { content:''; position:absolute; right:2px; top:1px; width:12px; height:12px; border-radius:50%; background:var(--emerald); }
`;

const LOGO_SVG = (size = 18) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="5" fill="#3ecf8e"/><circle cx="12" cy="12" r="9.5" stroke="#3ecf8e" stroke-width="2" stroke-opacity="0.7"/></svg>`;

const pageWrap = (w, h, body) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS} body{width:${w}px;height:${h}px;}</style></head><body>${body}</body></html>`;

const ASSETS = [
  // =========================================================================
  // SLIDE 1 — Full-Width Studio Stage + Floating PiP Window + Bottom Technical Strip
  // =========================================================================
  {
    name: '01-studio-recording-1280x800.png',
    width: 1280,
    height: 800,
    html: pageWrap(1280, 800, `
      <div class="draft-canvas">
        ${GRAIN_SVG}
        ${CROSSHAIRS}

        <!-- Top Editorial Header Row -->
        <div style="position:relative;z-index:3;display:flex;align-items:flex-end;justify-content:space-between;margin-bottom:22px;">
          <div>
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
              <span class="slide-num">01 / LIVE HLS ENGINE</span>
              <span style="color:var(--ink-3);">·</span>
              <span style="font-size:12px;font-weight:600;color:var(--ink-2);">YouCap by Acumo AI</span>
            </div>
            <div class="h1">Record in Chrome. Share in under a second.</div>
          </div>
          <div style="display:flex;gap:8px;padding-bottom:4px;">
            <span class="spec-chip mono">1080p60 WebCodecs</span>
            <span class="spec-chip spec-chip-dark mono">4s CMAF → R2</span>
          </div>
        </div>

        <!-- Centerpiece Full-Width Studio Frame + Floating PiP Overlay -->
        <div style="position:relative;z-index:3;flex:1;min-height:0;display:flex;flex-direction:column;">
          <div class="frame" style="flex:1;display:flex;position:relative;">
            <!-- Left Studio Controls Sidebar -->
            <div style="width:236px;background:var(--dark-bar);border-right:1px solid var(--dark-border);display:flex;flex-direction:column;">
              <div style="height:44px;padding:0 14px;border-bottom:1px solid var(--dark-border);display:flex;align-items:center;justify-content:space-between;">
                <div style="display:flex;align-items:center;gap:8px;">${LOGO_SVG(16)}<span style="font-weight:600;font-size:13px;">YouCap Studio</span></div>
                <span class="tag-d tag-d-rec mono">01:14</span>
              </div>
              <div style="padding:14px 12px;display:flex;flex-direction:column;gap:12px;font-size:12px;">
                <div>
                  <div style="font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:var(--dark-muted);margin-bottom:6px;font-weight:600;">Encoding</div>
                  <div style="display:flex;justify-content:space-between;">
                    <div class="seg-d"><span class="active">1080p</span><span>720p</span></div>
                    <div class="seg-d"><span class="active">30</span><span>60</span></div>
                  </div>
                </div>
                <div style="height:1px;background:var(--dark-border);"></div>
                <div style="display:flex;flex-direction:column;gap:8px;">
                  <div style="font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:var(--dark-muted);font-weight:600;">Inputs &amp; Mic Level</div>
                  <div style="display:flex;justify-content:space-between;align-items:center;"><span>Camera</span><div class="sw-d"></div></div>
                  <div style="display:flex;justify-content:space-between;align-items:center;"><span>Microphone</span><div class="sw-d"></div></div>
                  <div style="height:6px;border-radius:999px;background:#101010;border:1px solid var(--dark-border);overflow:hidden;"><div style="width:74%;height:100%;background:var(--emerald);"></div></div>
                  <div style="font-size:10.5px;color:var(--emerald);">Live mic signal OK</div>
                </div>
                <div style="height:1px;background:var(--dark-border);"></div>
                <div style="display:flex;flex-direction:column;gap:8px;">
                  <div style="font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:var(--dark-muted);font-weight:600;">Controls</div>
                  <div style="display:flex;justify-content:space-between;align-items:center;color:var(--dark-sec);"><span>3-2-1 Countdown</span><div class="sw-d"></div></div>
                  <div style="display:flex;justify-content:space-between;align-items:center;color:var(--dark-sec);"><span>Floating PiP</span><div class="sw-d"></div></div>
                  <div style="display:flex;justify-content:space-between;align-items:center;color:var(--dark-sec);"><span>Bake Circle</span><div class="sw-d"></div></div>
                </div>
              </div>
            </div>

            <!-- Right Studio Main Stage -->
            <div style="flex:1;display:flex;flex-direction:column;min-width:0;">
              <div style="height:44px;padding:0 16px;background:var(--dark-bar);border-bottom:1px solid var(--dark-border);display:flex;align-items:center;justify-content:space-between;font-size:12.5px;">
                <div style="color:var(--dark-sec);">youcap-videos / <strong style="color:var(--dark-text);">API v2 auth refactor walkthrough</strong></div>
                <div style="display:flex;gap:8px;">
                  <span class="btn-d">❚❚ Pause</span>
                  <span class="btn-d">Discard</span>
                  <span class="btn-d btn-d-red">■ Stop &amp; Copy Link</span>
                </div>
              </div>

              <!-- Captured VS Code Canvas -->
              <div style="flex:1;background:#0e1014;position:relative;display:flex;font-family:Consolas,monospace;font-size:12.5px;line-height:1.75;">
                <div style="width:170px;background:#13151a;border-right:1px solid #22252e;padding:14px 12px;color:#7e8591;font-size:11px;">
                  <div style="font-size:10px;color:#525866;letter-spacing:0.06em;margin-bottom:8px;">WORKSPACE</div>
                  <div style="color:#eef0f4;background:#1e222b;padding:3px 7px;border-radius:4px;">s3-signer.ts</div>
                  <div style="padding:3px 7px;">fmp4-muxer.ts</div>
                  <div style="padding:3px 7px;">hls-uploader.ts</div>
                  <div style="padding:3px 7px;">compositor.ts</div>
                  <div style="padding:3px 7px;">wrangler.jsonc</div>
                </div>
                <div style="flex:1;padding:18px 22px;color:#c9d1d9;">
                  <div style="color:#6b7280;margin-bottom:6px;">// Hardware-accelerated H.264/AAC → 4s CMAF segments → Direct R2 PUT</div>
                  <div><span style="color:#ff7b72;">export async function</span> <span style="color:#d2a8ff;">uploadSegment</span>(key: <span style="color:#79c0ff;">string</span>, bytes: <span style="color:#79c0ff;">Uint8Array</span>) {</div>
                  <div style="padding-left:20px;"><span style="color:#ff7b72;">const</span> { url, headers } = <span style="color:#ff7b72;">await</span> <span style="color:#d2a8ff;">signS3Request</span>(config, { method: <span style="color:#a5d6ff;">'PUT'</span>, key, body: bytes });</div>
                  <div style="padding-left:20px;"><span style="color:#ff7b72;">const</span> res = <span style="color:#ff7b72;">await</span> <span style="color:#d2a8ff;">fetch</span>(url, { method: <span style="color:#a5d6ff;">'PUT'</span>, headers, body: bytes });</div>
                  <div style="padding-left:20px;"><span style="color:#ff7b72;">return</span> <span style="color:#d2a8ff;">buildPublicObjectUrl</span>(config, key);</div>
                  <div>}</div>
                  <div style="margin-top:18px;display:inline-flex;align-items:center;gap:8px;padding:7px 12px;border-radius:6px;background:rgba(62,207,142,0.1);border:1px solid rgba(62,207,142,0.28);color:#3ecf8e;font-size:11.5px;">
                    ✓ seg-00017.m4s uploaded directly to R2 in 114ms · OPFS queue synced
                  </div>
                </div>

                <!-- Subtle capture status corner badge -->
                <div style="position:absolute;bottom:18px;left:188px;padding:6px 12px;border-radius:6px;background:rgba(22,22,22,0.9);border:1px solid #2e2e2e;font-size:11px;color:#a0a0a0;">
                  Window Capture · Audio Mixed (Mic + System)
                </div>
              </div>

              <!-- Attached Bottom Telemetry Bar -->
              <div style="height:38px;padding:0 16px;background:var(--dark-surface);border-top:1px solid var(--dark-border);display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:var(--dark-sec);" class="mono">
                <div>1080p · 30fps &nbsp;|&nbsp; Stream: 18/18 segments &nbsp;|&nbsp; 24.62 MB uploaded</div>
                <span class="tag-d tag-d-ok">OPFS Crash-Safe Active</span>
              </div>
            </div>

            <!-- Detached Floating Document PiP Mini-Window Hovering Top-Right -->
            <div style="position:absolute;right:24px;top:64px;width:166px;padding:12px 10px;border-radius:12px;background:#161616;border:1px solid #3c3c3c;box-shadow:0 22px 48px rgba(0,0,0,0.68);display:flex;flex-direction:column;align-items:center;gap:9px;z-index:6;">
              <div style="width:104px;height:104px;border-radius:50%;overflow:hidden;border:2px solid #3ecf8e;">
                ${presenterImgTag}
              </div>
              <div style="display:flex;align-items:center;gap:6px;background:#1f1f1f;border:1px solid #323232;border-radius:6px;padding:4px 7px;font-size:10.5px;">
                <span style="width:6px;height:6px;border-radius:50%;background:#ef4444;"></span>
                <span class="mono" style="font-weight:600;">01:14</span>
                <span style="padding:2px 6px;border-radius:4px;background:var(--danger-bg);color:#fecaca;font-weight:600;">■ Stop</span>
              </div>
              <div style="font-size:9.5px;color:var(--dark-muted);letter-spacing:0.03em;">FLOATING PiP OVER APPS</div>
            </div>
          </div>
        </div>

        <!-- Bottom Architectural Feature Strip -->
        <div style="position:relative;z-index:3;margin-top:18px;display:grid;grid-template-columns:repeat(3,1fr);gap:14px;">
          <div style="padding:12px 16px;border-radius:8px;background:var(--paper-card);border:1px solid var(--paper-border);display:flex;justify-content:space-between;align-items:center;">
            <div><div style="font-size:13px;font-weight:700;">Live Mic Meter &amp; 3-2-1</div><div style="font-size:11.5px;color:var(--ink-2);">Never record a silent take again</div></div>
            <span class="slide-num">01</span>
          </div>
          <div style="padding:12px 16px;border-radius:8px;background:var(--paper-card);border:1px solid var(--paper-border);display:flex;justify-content:space-between;align-items:center;">
            <div><div style="font-size:13px;font-weight:700;">Pause, Resume &amp; Discard</div><div style="font-size:11.5px;color:var(--ink-2);">Auto-cleans discarded R2 segments</div></div>
            <span class="slide-num">02</span>
          </div>
          <div style="padding:12px 16px;border-radius:8px;background:var(--paper-card);border:1px solid var(--paper-border);display:flex;justify-content:space-between;align-items:center;">
            <div><div style="font-size:13px;font-weight:700;">Always-on-Top PiP Bubble</div><div style="font-size:11.5px;color:var(--ink-2);">Floats over VS Code, Terminal &amp; tabs</div></div>
            <span class="slide-num">03</span>
          </div>
        </div>
      </div>
    `),
  },

  // =========================================================================
  // SLIDE 2 — BYOS Architecture Flow Diagram + 2-Card Bento Proof (Zero Blur Clone!)
  // =========================================================================
  {
    name: '02-byos-storage-1280x800.png',
    width: 1280,
    height: 800,
    html: pageWrap(1280, 800, `
      <div class="draft-canvas">
        ${GRAIN_SVG}
        ${CROSSHAIRS}

        <!-- Header -->
        <div style="position:relative;z-index:3;display:flex;align-items:flex-end;justify-content:space-between;margin-bottom:24px;">
          <div>
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
              <span class="slide-num">02 / ZERO-MIDDLEMAN ARCHITECTURE</span>
              <span style="color:var(--ink-3);">·</span>
              <span style="font-size:12px;font-weight:600;color:var(--ink-2);">Cloudflare R2 · AWS S3 · Backblaze B2</span>
            </div>
            <div class="h1">Your bucket. Your keys. Zero video limits.</div>
          </div>
          <span class="spec-chip spec-chip-dark mono">10 GB Free · $0 Egress on R2</span>
        </div>

        <!-- Visual 3-Node Direct Dataflow Schematic -->
        <div style="position:relative;z-index:3;padding:18px 24px;border-radius:10px;background:var(--paper-card);border:1px solid var(--paper-border);margin-bottom:20px;display:flex;align-items:center;justify-content:space-between;gap:16px;">
          <div style="display:flex;align-items:center;gap:12px;">
            <div style="width:40px;height:40px;border-radius:8px;background:var(--ink);display:flex;align-items:center;justify-content:center;">${LOGO_SVG(20)}</div>
            <div><div style="font-size:14px;font-weight:700;">YouCap Extension</div><div class="mono" style="font-size:11px;color:var(--ink-2);">chrome.storage.local</div></div>
          </div>

          <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;">
            <span class="mono" style="font-size:11px;font-weight:700;color:var(--emerald-deep);">DIRECT AWS SIGV4 PUT →</span>
            <div style="width:100%;height:2px;background:repeating-linear-gradient(90deg,#157a52 0,#157a52 8px,transparent 8px,transparent 14px);"></div>
            <span style="font-size:10.5px;color:var(--ink-3);">0 bytes touch YouCap servers</span>
          </div>

          <div style="display:flex;align-items:center;gap:12px;padding:10px 16px;border-radius:8px;background:#141414;color:#f5f5f5;border:1px solid #2e7d57;">
            <div style="width:10px;height:10px;border-radius:50%;background:#3ecf8e;"></div>
            <div><div style="font-size:13.5px;font-weight:700;">Your R2 / S3 Bucket</div><div class="mono" style="font-size:11px;color:#a0a0a0;">init.mp4 · *.m4s · index.m3u8</div></div>
          </div>

          <div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;">
            <span class="mono" style="font-size:11px;font-weight:700;color:var(--ink-2);">STREAM DIRECT TO VIEWER →</span>
            <div style="width:100%;height:2px;background:repeating-linear-gradient(90deg,#4b525a 0,#4b525a 8px,transparent 8px,transparent 14px);"></div>
            <span style="font-size:10.5px;color:var(--ink-3);">Native Safari + hls.js</span>
          </div>

          <div style="display:flex;align-items:center;gap:12px;">
            <div style="width:40px;height:40px;border-radius:8px;background:var(--emerald-bg);border:1px solid var(--emerald-border);color:#3ecf8e;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:15px;">▶</div>
            <div><div style="font-size:14px;font-weight:700;">Clean /v/ Link</div><div class="mono" style="font-size:11px;color:var(--ink-2);">OG Previews + 1x–2x</div></div>
          </div>
        </div>

        <!-- 2-Column Dark Console Bento Cards -->
        <div style="position:relative;z-index:3;flex:1;min-height:0;display:grid;grid-template-columns:1.08fr 0.92fr;gap:20px;">
          <!-- Left Card: Smart R2 Setup Form -->
          <div class="frame" style="display:flex;flex-direction:column;">
            <div style="height:44px;padding:0 18px;background:var(--dark-bar);border-bottom:1px solid var(--dark-border);display:flex;align-items:center;justify-content:space-between;">
              <span style="font-size:13px;font-weight:600;">Storage Settings</span>
              <div class="seg-d"><span class="active">Cloudflare R2</span><span>AWS S3</span><span>B2</span><span>Custom</span></div>
            </div>
            <div style="padding:18px 20px;flex:1;display:flex;flex-direction:column;gap:14px;">
              <div>
                <div style="font-size:11.5px;color:var(--dark-sec);margin-bottom:5px;display:flex;justify-content:space-between;"><span>Endpoint</span><span style="color:var(--emerald);">✓ Smart Paste auto-splits bucket</span></div>
                <div class="mono" style="height:34px;padding:0 11px;border-radius:6px;background:#161616;border:1px solid var(--dark-border-2);display:flex;align-items:center;font-size:12px;">https://7fa098ec7e2db2eedb.r2.cloudflarestorage.com</div>
              </div>
              <div style="display:grid;grid-template-columns:1.4fr 0.6fr;gap:12px;">
                <div>
                  <div style="font-size:11.5px;color:var(--dark-sec);margin-bottom:5px;">Bucket Name</div>
                  <div class="mono" style="height:34px;padding:0 11px;border-radius:6px;background:#161616;border:1px solid var(--dark-border-2);display:flex;align-items:center;font-size:12px;">youcap-videos</div>
                </div>
                <div>
                  <div style="font-size:11.5px;color:var(--dark-sec);margin-bottom:5px;">Region</div>
                  <div class="mono" style="height:34px;padding:0 11px;border-radius:6px;background:#161616;border:1px solid var(--dark-border-2);display:flex;align-items:center;font-size:12px;">auto</div>
                </div>
              </div>
              <div>
                <div style="font-size:11.5px;color:var(--dark-sec);margin-bottom:5px;">Public Base URL</div>
                <div class="mono" style="height:34px;padding:0 11px;border-radius:6px;background:#161616;border:1px solid var(--dark-border-2);display:flex;align-items:center;font-size:12px;">https://pub-c37fd91db9854de6.r2.dev</div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                <div>
                  <div style="font-size:11.5px;color:var(--dark-sec);margin-bottom:5px;">Access Key ID (Scoped)</div>
                  <div class="mono" style="height:34px;padding:0 11px;border-radius:6px;background:#161616;border:1px solid var(--dark-border-2);display:flex;align-items:center;font-size:12px;">a8f2c19d4e70b31a...</div>
                </div>
                <div>
                  <div style="font-size:11.5px;color:var(--dark-sec);margin-bottom:5px;">Secret Access Key</div>
                  <div class="mono" style="height:34px;padding:0 11px;border-radius:6px;background:#161616;border:1px solid var(--dark-border-2);display:flex;align-items:center;font-size:12px;">••••••••••••••••••••</div>
                </div>
              </div>
            </div>
            <div style="padding:11px 20px;border-top:1px solid var(--dark-border);background:rgba(0,0,0,0.2);display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:var(--dark-sec);">
              <span>60-second R2 guide + 1-click CORS copy included</span>
              <span class="btn-d btn-d-ok" style="height:28px;">Saved Locally ✓</span>
            </div>
          </div>

          <!-- Right Card: 4-Step Live Verification Diagnostics -->
          <div class="frame" style="display:flex;flex-direction:column;">
            <div style="height:44px;padding:0 18px;background:var(--dark-bar);border-bottom:1px solid var(--dark-border);display:flex;align-items:center;justify-content:space-between;">
              <span style="font-size:13px;font-weight:600;">1-Click Connection Diagnostics</span>
              <span class="tag-d tag-d-ok">4/4 Passed</span>
            </div>
            <div style="padding:16px 18px;flex:1;display:flex;flex-direction:column;gap:10px;">
              ${[
                ['Signed PUT (Upload & Credentials)', 'Uploaded youcap/_healthcheck/probe.txt'],
                ['Signed GET (Library Sync)', 'Verified signed read from bucket'],
                ['Public URL Read (HLS Playback)', 'HTTP 200 + CORS GET verified'],
                ['Signed DELETE (Cleanup)', 'Probe object removed cleanly'],
              ].map(([title, sub]) => `
                <div style="padding:12px 14px;border-radius:8px;background:var(--dark-surface);border:1px solid var(--dark-border);display:flex;align-items:center;justify-content:space-between;gap:12px;">
                  <div style="display:flex;align-items:center;gap:12px;">
                    <div style="width:24px;height:24px;border-radius:50%;background:var(--emerald-bg);border:1px solid var(--emerald-border);color:#3ecf8e;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;">✓</div>
                    <div>
                      <div style="font-size:13px;font-weight:600;">${title}</div>
                      <div class="mono" style="font-size:11px;color:var(--dark-sec);margin-top:2px;">${sub}</div>
                    </div>
                  </div>
                  <span class="tag-d tag-d-ok">OK</span>
                </div>
              `).join('')}
            </div>
            <div style="padding:11px 18px;border-top:1px solid var(--dark-border);background:rgba(0,0,0,0.2);font-size:11.5px;color:var(--dark-sec);">
              Plain-English troubleshooting for CORS, token scope &amp; bucket names
            </div>
          </div>
        </div>
      </div>
    `),
  },

  // =========================================================================
  // SLIDE 3 — Dual-Surface Library: Chrome Popup Front-Left + Full Video Library Right
  // =========================================================================
  {
    name: '03-video-library-1280x800.png',
    width: 1280,
    height: 800,
    html: pageWrap(1280, 800, `
      <div class="draft-canvas">
        ${GRAIN_SVG}
        ${CROSSHAIRS}

        <!-- Top Split Header -->
        <div style="position:relative;z-index:3;display:flex;align-items:flex-end;justify-content:space-between;margin-bottom:26px;">
          <div>
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
              <span class="slide-num">03 / ZERO-LOGIN LIBRARY</span>
              <span style="color:var(--ink-3);">·</span>
              <span style="font-size:12px;font-weight:600;color:var(--ink-2);">Instant _index.json + Local Cache</span>
            </div>
            <div class="h1">One bucket. Synced on every laptop.</div>
          </div>
          <div style="display:flex;gap:8px;padding-bottom:4px;">
            <span class="spec-chip mono">0ms Popup Load</span>
            <span class="spec-chip spec-chip-dark mono">Search · Rename · Delete</span>
          </div>
        </div>

        <!-- Side-by-Side Dual-Surface Product Stage -->
        <div style="position:relative;z-index:3;flex:1;min-height:0;display:grid;grid-template-columns:346px 1fr;gap:20px;align-items:start;">
          <!-- Left: Crisp Chrome Extension Popup -->
          <div class="frame" style="border-color:#353535;">
            <div style="height:44px;padding:0 14px;background:var(--dark-bar);border-bottom:1px solid var(--dark-border);display:flex;align-items:center;justify-content:space-between;">
              <div style="display:flex;align-items:center;gap:8px;">${LOGO_SVG(16)}<strong style="font-size:13.5px;">YouCap</strong><span class="tag-d">BYOS</span></div>
              <span class="btn-d" style="height:25px;font-size:11px;padding:0 9px;">Settings</span>
            </div>
            <div style="padding:14px;display:flex;flex-direction:column;gap:12px;">
              <div style="padding:12px;border-radius:8px;background:var(--dark-surface);border:1px solid var(--dark-border);">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                  <span class="tag-d tag-d-ok">● R2 Connected</span>
                  <span class="mono" style="font-size:11px;color:var(--dark-sec);">youcap-videos</span>
                </div>
                <div class="btn-d btn-d-ok" style="width:100%;height:36px;font-size:13px;">New Recording</div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--dark-muted);padding:0 2px;">
                <span style="font-weight:600;letter-spacing:0.06em;">RECENT CAPTURES (12)</span>
                <span style="color:var(--dark-sec);">Manage Library →</span>
              </div>
              <div style="border-radius:8px;background:var(--dark-surface);border:1px solid var(--dark-border);overflow:hidden;">
                ${[
                  ['API v2 auth refactor', '2m ago', '1:14', '#1e4d37'],
                  ['Cloudflare D1 migration', '1h ago', '3:22', '#1d3b5c'],
                  ['Onboarding bug repro', '1d ago', '0:48', '#3e2652'],
                  ['PR #418 design review', '2d ago', '2:05', '#4a3819'],
                ].map(([t, rel, len, col]) => `
                  <div style="display:flex;align-items:center;gap:9px;padding:10px;border-bottom:1px solid rgba(255,255,255,0.04);">
                    <div style="width:52px;height:32px;border-radius:4px;background:linear-gradient(135deg,${col},#111);border:1px solid #303030;position:relative;flex-shrink:0;">
                      <span class="mono" style="position:absolute;right:3px;bottom:2px;font-size:8.5px;background:rgba(0,0,0,0.8);padding:0 3px;border-radius:2px;">${len}</span>
                    </div>
                    <div style="flex:1;min-width:0;">
                      <div style="font-size:12px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${t}</div>
                      <div style="font-size:10.5px;color:var(--dark-muted);">${rel}</div>
                    </div>
                    <span class="btn-d" style="height:24px;padding:0 8px;font-size:11px;">Copy</span>
                  </div>
                `).join('')}
              </div>
            </div>
            <div style="padding:10px 14px;border-top:1px solid var(--dark-border);display:flex;justify-content:space-between;font-size:10.5px;color:var(--dark-muted);">
              <span>Built by <strong style="color:var(--dark-sec);">Acumo AI</strong></span>
              <span>Open Source ↗</span>
            </div>
          </div>

          <!-- Right: Full Video Library Console -->
          <div class="frame" style="height:568px;display:flex;flex-direction:column;">
            <div style="height:44px;padding:0 18px;background:var(--dark-bar);border-bottom:1px solid var(--dark-border);display:flex;align-items:center;justify-content:space-between;font-size:12.5px;">
              <div style="display:flex;align-items:center;gap:8px;color:var(--dark-sec);">
                ${LOGO_SVG(15)}<strong style="color:var(--dark-text);">YouCap</strong><span>/</span><span>youcap-videos</span><span>/</span><strong style="color:var(--dark-text);">Video Library</strong>
              </div>
              <div style="display:flex;gap:8px;"><span class="btn-d" style="height:26px;font-size:11.5px;">Sync</span><span class="btn-d" style="height:26px;font-size:11.5px;">Rebuild Index</span><span class="btn-d btn-d-ok" style="height:26px;font-size:11.5px;">Open Studio</span></div>
            </div>
            <div style="padding:16px 18px;flex:1;display:flex;flex-direction:column;gap:12px;">
              <div style="height:36px;padding:0 12px;border-radius:6px;background:#161616;border:1px solid var(--dark-border-2);display:flex;align-items:center;justify-content:space-between;font-size:12.5px;color:var(--dark-muted);">
                <span>Search clips by title or ID…</span>
                <span class="mono" style="font-size:11px;">12 recordings in _index.json</span>
              </div>
              <div style="background:var(--dark-surface);border:1px solid var(--dark-border);border-radius:8px;overflow:hidden;flex:1;">
                ${[
                  ['API v2 auth refactor walkthrough', '/v/a9k2x1', '1:14', 'Dec 28', '#1e4d37', true],
                  ['Cloudflare D1 migration demo', '/v/m4p8q2', '3:22', 'Dec 28', '#1d3b5c', false],
                  ['Onboarding flow bug repro', '/v/t7w3n9', '0:48', 'Dec 27', '#3e2652', false],
                  ['PR #418 design system review', '/v/k2r6v5', '2:05', 'Dec 26', '#4a3819', false],
                  ['Q4 voice agent architecture', '/v/c8j1z4', '4:15', 'Dec 24', '#1a4242', false],
                  ['Stripe webhook debugging', '/v/p3n7x8', '1:52', 'Dec 23', '#3a222a', false],
                ].map(([t, sid, len, dt, col, copied]) => `
                  <div style="display:flex;align-items:center;gap:12px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.045);">
                    <div style="width:62px;height:36px;border-radius:5px;background:linear-gradient(135deg,${col},#111);border:1px solid #303030;position:relative;flex-shrink:0;">
                      <span class="mono" style="position:absolute;right:4px;bottom:2px;font-size:9px;background:rgba(0,0,0,0.8);padding:1px 4px;border-radius:3px;">${len}</span>
                    </div>
                    <div style="flex:1;min-width:0;">
                      <div style="font-size:13px;font-weight:500;color:var(--dark-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${t}</div>
                      <div class="mono" style="font-size:10.5px;color:var(--dark-muted);margin-top:2px;">${sid} · ${dt}, 2026</div>
                    </div>
                    <div style="display:flex;gap:5px;flex-shrink:0;">
                      <span class="btn-d ${copied ? 'btn-d-ok' : ''}" style="height:26px;padding:0 9px;font-size:11px;">${copied ? 'Copied ✓' : 'Copy'}</span>
                      <span class="btn-d" style="height:26px;padding:0 8px;font-size:11px;">Open ↗</span>
                      <span class="btn-d" style="height:26px;padding:0 8px;font-size:11px;">Rename</span>
                      <span class="btn-d btn-d-red" style="height:26px;padding:0 8px;font-size:11px;">Delete</span>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
    `),
  },

  // =========================================================================
  // SLIDE 4 — Clean Watch Page + Overlapping Team Chat (Slack/Discord) Link Unfurl Card
  // =========================================================================
  {
    name: '04-watch-page-1280x800.png',
    width: 1280,
    height: 800,
    html: pageWrap(1280, 800, `
      <div class="draft-canvas">
        ${GRAIN_SVG}
        ${CROSSHAIRS}

        <!-- Top Editorial Header -->
        <div style="position:relative;z-index:3;display:flex;align-items:flex-end;justify-content:space-between;margin-bottom:22px;">
          <div>
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">
              <span class="slide-num">04 / INSTANT EDGE WATCH PAGE</span>
              <span style="color:var(--ink-3);">·</span>
              <span style="font-size:12px;font-weight:600;color:var(--ink-2);">Native Safari HLS + hls.js</span>
            </div>
            <div class="h1">Paste a link. Watch without the Loom bloat.</div>
          </div>
          <div style="display:flex;gap:8px;padding-bottom:4px;">
            <span class="spec-chip mono">?t= Timestamp Links</span>
            <span class="spec-chip spec-chip-dark mono">1x – 2x Speed</span>
          </div>
        </div>

        <!-- Main Watch Page + Overlapping Team Chat Preview Card -->
        <div style="position:relative;z-index:3;flex:1;min-height:0;">
          <div class="frame" style="width:940px;height:560px;display:flex;flex-direction:column;">
            <div style="height:44px;padding:0 18px;background:var(--dark-bar);border-bottom:1px solid var(--dark-border);display:flex;align-items:center;justify-content:space-between;font-size:12px;">
              <div style="display:flex;align-items:center;gap:8px;color:var(--dark-sec);">
                ${LOGO_SVG(15)}<strong style="color:var(--dark-text);">YouCap</strong><span>/</span><span class="mono">pub-demo.r2.dev</span><span>/</span><strong style="color:var(--dark-text);">API v2 auth refactor walkthrough</strong>
              </div>
              <span class="tag-d tag-d-ok">BYOS HLS</span>
            </div>
            <div style="flex:1;background:#0c0d10;position:relative;padding:24px 28px;font-family:Consolas,monospace;font-size:13px;line-height:1.8;color:#9fb0c3;">
              <div style="color:#3ecf8e;margin-bottom:6px;">// Direct HLS playback from creator-owned Cloudflare R2</div>
              <div><span style="color:#ff7b72;">const</span> row = <span style="color:#ff7b72;">await</span> env.DB.<span style="color:#d2a8ff;">prepare</span>(<span style="color:#a5d6ff;">'SELECT * FROM videos WHERE short_id = ?'</span>).<span style="color:#d2a8ff;">first</span>();</div>
              <div><span style="color:#ff7b72;">return</span> <span style="color:#d2a8ff;">renderWatchPage</span>({ manifestUrl: row.manifest_url });</div>

              <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;">
                <div style="width:74px;height:74px;border-radius:50%;background:rgba(30,77,55,0.92);border:2px solid #3ecf8e;box-shadow:0 16px 40px rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="#ecfdf5" style="margin-left:3px;"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                </div>
              </div>

              <div style="position:absolute;bottom:52px;left:22px;width:88px;height:88px;border-radius:50%;border:2.5px solid #fff;box-shadow:0 8px 22px rgba(0,0,0,0.55);overflow:hidden;">
                ${presenterImgTag}
              </div>

              <div style="position:absolute;left:0;right:0;bottom:0;padding:12px 18px;background:linear-gradient(transparent,rgba(0,0,0,0.88));display:flex;align-items:center;gap:12px;">
                <span style="font-size:12px;color:#fff;">▶</span>
                <span class="mono" style="font-size:11.5px;color:#d4d4d8;">0:42 / 1:14</span>
                <div style="flex:1;height:5px;border-radius:999px;background:rgba(255,255,255,0.2);overflow:hidden;"><div style="width:57%;height:100%;background:#3ecf8e;"></div></div>
              </div>
            </div>
            <div style="padding:14px 20px;background:var(--dark-surface);border-top:1px solid var(--dark-border);display:flex;justify-content:space-between;align-items:center;">
              <div>
                <div style="font-size:15px;font-weight:600;">API v2 auth refactor walkthrough</div>
                <div style="font-size:12px;color:var(--dark-sec);margin-top:2px;">1:14 · Recorded Dec 28, 2026 · Streamed directly from creator storage</div>
              </div>
              <div style="display:flex;gap:8px;align-items:center;">
                <div class="seg-d"><span>1x</span><span class="active">1.5x</span><span>2x</span></div>
                <span class="btn-d btn-d-ok">Copy Link</span>
                <span class="btn-d">Copy @ 0:42</span>
              </div>
            </div>
          </div>

          <!-- Overlapping Team Chat (Slack/Discord) OpenGraph Preview Card -->
          <div style="position:absolute;right:0;bottom:22px;width:362px;background:var(--paper-card);border:1px solid rgba(17,19,21,0.16);border-radius:12px;box-shadow:0 24px 60px rgba(17,19,21,0.22);padding:16px 18px;z-index:5;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
              <span style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--emerald-deep);">SLACK / DISCORD PREVIEW</span>
              <span class="mono" style="font-size:10.5px;color:var(--ink-3);">OpenGraph</span>
            </div>
            <div style="font-size:12px;color:#157a52;margin-bottom:10px;" class="mono">https://watch.youcap.dev/v/a9k2x1?t=42</div>
            <div style="border-left:3px solid #3ecf8e;padding-left:12px;">
              <div style="font-size:13.5px;font-weight:700;color:var(--ink);">API v2 auth refactor walkthrough</div>
              <div style="font-size:11.5px;color:var(--ink-2);margin:3px 0 10px;">Duration 1:14 · Direct BYOS HLS via YouCap</div>
              <div style="height:108px;border-radius:6px;background:linear-gradient(135deg,#15201c,#0e1014);border:1px solid rgba(17,19,21,0.12);position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;">
                <div style="width:36px;height:36px;border-radius:50%;background:rgba(30,77,55,0.92);border:1.5px solid #3ecf8e;display:flex;align-items:center;justify-content:center;">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="#ecfdf5" style="margin-left:2px;"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                </div>
                <div style="position:absolute;left:10px;bottom:10px;width:36px;height:36px;border-radius:50%;border:1.5px solid #fff;overflow:hidden;">${presenterImgTag}</div>
                <span class="mono" style="position:absolute;right:8px;bottom:8px;font-size:10px;background:rgba(0,0,0,0.8);color:#fff;padding:2px 6px;border-radius:4px;">1:14</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    `),
  },

  // =========================================================================
  // SMALL PROMO TILE (440x280) — Architectural Studio Paper + Dark Console Pill
  // =========================================================================
  {
    name: 'promo-small-440x280.png',
    width: 440,
    height: 280,
    html: pageWrap(440, 280, `
      <div style="position:relative;width:440px;height:280px;padding:24px 26px;background-color:#f3f2ed;background-image:radial-gradient(ellipse 80% 60% at 90% 5%,rgba(62,207,142,0.22),transparent 65%),linear-gradient(to right,rgba(17,19,21,0.05) 1px,transparent 1px),linear-gradient(to bottom,rgba(17,19,21,0.05) 1px,transparent 1px);background-size:100% 100%,28px 28px,28px 28px;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;">
        ${GRAIN_SVG}
        <div style="position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:10px;">
            <div style="width:38px;height:38px;border-radius:9px;background:#141414;border:1px solid #2e2e2e;display:flex;align-items:center;justify-content:center;">${LOGO_SVG(21)}</div>
            <div>
              <div style="font-size:19px;font-weight:700;letter-spacing:-0.03em;line-height:1.1;color:var(--ink);">YouCap</div>
              <div style="font-size:11px;font-weight:600;color:var(--ink-2);">by Acumo AI</div>
            </div>
          </div>
          <span class="mono" style="padding:3px 9px;border-radius:5px;background:#141414;color:#3ecf8e;font-size:10.5px;font-weight:700;">BYOS</span>
        </div>

        <div style="position:relative;z-index:2;">
          <div style="font-size:25px;font-weight:700;letter-spacing:-0.04em;line-height:1.14;color:var(--ink);margin-bottom:7px;">
            Screen recording without<br/>the Loom tax.
          </div>
          <div style="font-size:12.5px;color:var(--ink-2);line-height:1.45;">
            Live HLS to your own Cloudflare R2 or S3 bucket.
          </div>
        </div>

        <div style="position:relative;z-index:2;display:flex;gap:6px;">
          <span style="padding:4px 9px;border-radius:5px;background:var(--paper-card);border:1px solid var(--paper-border);font-size:11px;font-weight:600;color:var(--ink);">Cloudflare R2</span>
          <span style="padding:4px 9px;border-radius:5px;background:var(--paper-card);border:1px solid var(--paper-border);font-size:11px;font-weight:600;color:var(--ink);">AWS S3</span>
          <span style="padding:4px 9px;border-radius:5px;background:#1e4d37;color:#ecfdf5;font-size:11px;font-weight:600;">&lt;1s Links</span>
        </div>
      </div>
    `),
  },

  // =========================================================================
  // MARQUEE PROMO TILE (1400x560) — Architectural Drafting Grid + Dark Studio Hardware Card
  // =========================================================================
  {
    name: 'promo-marquee-1400x560.png',
    width: 1400,
    height: 560,
    html: pageWrap(1400, 560, `
      <div style="position:relative;width:1400px;height:560px;background-color:#f3f2ed;background-image:radial-gradient(ellipse 55% 75% at 88% 12%,rgba(62,207,142,0.22),transparent 65%),linear-gradient(to right,rgba(17,19,21,0.045) 1px,transparent 1px),linear-gradient(to bottom,rgba(17,19,21,0.045) 1px,transparent 1px);background-size:100% 100%,40px 40px,40px 40px;overflow:hidden;">
        ${GRAIN_SVG}
        ${CROSSHAIRS}

        <div style="position:relative;z-index:3;height:100%;padding:0 68px;display:grid;grid-template-columns:1.06fr 1fr;gap:48px;align-items:center;">
          <div>
            <div style="display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:6px;background:var(--paper-card);border:1px solid var(--paper-border);font-size:12px;font-weight:600;color:var(--ink);margin-bottom:20px;">
              ${LOGO_SVG(15)}<span>YouCap by Acumo AI · Open Source BYOS</span>
            </div>
            <div style="font-size:56px;font-weight:800;letter-spacing:-0.045em;line-height:1.03;color:var(--ink);margin-bottom:18px;">
              Screen recording without the Loom tax.
            </div>
            <div style="font-size:18.5px;line-height:1.55;color:var(--ink-2);max-width:560px;margin-bottom:26px;">
              Encode 1080p60 WebCodecs live in Chrome and stream directly to your own Cloudflare R2 or S3 bucket. Instant links in under 1 second, zero paywalls.
            </div>
            <div style="display:flex;gap:10px;">
              <span class="spec-chip spec-chip-dark mono">Cloudflare R2 · S3 · B2</span>
              <span class="spec-chip mono" style="border-color:rgba(21,122,82,0.35);color:var(--emerald-deep);">&lt;1s Live HLS Links</span>
              <span class="spec-chip mono">$0 Egress</span>
            </div>
          </div>

          <div class="frame" style="height:412px;display:flex;flex-direction:column;">
            <div style="height:42px;padding:0 16px;background:var(--dark-bar);border-bottom:1px solid var(--dark-border);display:flex;align-items:center;justify-content:space-between;">
              <div style="display:flex;align-items:center;gap:8px;">${LOGO_SVG(15)}<span style="font-weight:600;font-size:13px;">YouCap Studio</span><span style="font-size:11px;color:var(--dark-muted);">youcap-videos</span></div>
              <span class="tag-d tag-d-rec mono">● REC 01:14</span>
            </div>
            <div style="flex:1;background:#0e1014;padding:22px 24px;font-family:Consolas,monospace;font-size:13px;line-height:1.85;color:#9fb0c3;position:relative;">
              <div style="color:#3ecf8e;margin-bottom:6px;">✓ 18/18 segments uploaded directly to R2 (24.6 MB)</div>
              <div><span style="color:#ff7b72;">export async function</span> <span style="color:#d2a8ff;">streamToR2</span>(seg: <span style="color:#79c0ff;">Uint8Array</span>) {</div>
              <div style="padding-left:18px;"><span style="color:#ff7b72;">const</span> url = <span style="color:#ff7b72;">await</span> s3.<span style="color:#d2a8ff;">putObject</span>(key, seg);</div>
              <div style="padding-left:18px;"><span style="color:#ff7b72;">return</span> url; <span style="color:#6e7681;">// zero vendor lock-in</span></div>
              <div>}</div>

              <div style="position:absolute;bottom:20px;right:22px;width:112px;height:112px;border-radius:50%;border:3px solid #fff;box-shadow:0 12px 30px rgba(0,0,0,0.55);overflow:hidden;">
                ${presenterImgTag}
              </div>
            </div>
            <div style="padding:11px 16px;background:var(--dark-surface);border-top:1px solid var(--dark-border);display:flex;justify-content:space-between;align-items:center;font-size:11.5px;">
              <span class="mono" style="color:var(--dark-sec);">1080p · 30fps · OPFS crash-safe</span>
              <span class="tag-d tag-d-ok">4/4 R2 Checks Passed</span>
            </div>
          </div>
        </div>
      </div>
    `),
  },

  // =========================================================================
  // MICROSOFT EDGE STORE LOGO (300x300)
  // =========================================================================
  {
    name: 'store-icon-300x300.png',
    width: 300,
    height: 300,
    html: pageWrap(300, 300, `
      <div style="width:300px;height:300px;background:#161616;display:flex;align-items:center;justify-content:center;">
        <div style="width:244px;height:244px;border-radius:52px;background:#1c1c1c;border:4px solid #2e2e2e;display:flex;align-items:center;justify-content:center;">
          <svg width="164" height="164" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="9.5" stroke="#2e9b6b" stroke-width="2"/>
            <circle cx="12" cy="12" r="5" fill="#3ecf8e"/>
          </svg>
        </div>
      </div>
    `),
  },
];

// Convert RGBA PNG (color type 6) to 24-bit RGB PNG (color type 2, zero alpha) for Chrome Web Store compliance
function stripPngAlpha(pngBuf) {
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  const idats = [];

  while (pos < pngBuf.length) {
    const len = pngBuf.readUInt32BE(pos);
    const type = pngBuf.toString('ascii', pos + 4, pos + 8);
    const data = pngBuf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idats.push(data);
    }
    pos += 12 + len;
  }

  if (colorType !== 6) return pngBuf;

  const inflated = zlib.inflateSync(Buffer.concat(idats));
  const strideIn = width * 4;
  const rawRgba = Buffer.alloc(height * strideIn);

  function paeth(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    return pb <= pc ? b : c;
  }

  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (strideIn + 1)];
    const srcOff = y * (strideIn + 1) + 1;
    const dstOff = y * strideIn;
    for (let x = 0; x < strideIn; x++) {
      const val = inflated[srcOff + x];
      const left = x >= 4 ? rawRgba[dstOff + x - 4] : 0;
      const up = y > 0 ? rawRgba[dstOff - strideIn + x] : 0;
      const upLeft = y > 0 && x >= 4 ? rawRgba[dstOff - strideIn + x - 4] : 0;
      let recon = val;
      if (filter === 1) recon = (val + left) & 0xff;
      else if (filter === 2) recon = (val + up) & 0xff;
      else if (filter === 3) recon = (val + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paeth(left, up, upLeft)) & 0xff;
      rawRgba[dstOff + x] = recon;
    }
  }

  const rgbRows = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) {
    const rowOut = y * (width * 3 + 1);
    rgbRows[rowOut] = 0;
    for (let x = 0; x < width; x++) {
      const iIn = y * strideIn + x * 4;
      const iOut = rowOut + 1 + x * 3;
      rgbRows[iOut] = rawRgba[iIn];
      rgbRows[iOut + 1] = rawRgba[iIn + 1];
      rgbRows[iOut + 2] = rawRgba[iIn + 2];
    }
  }

  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function makeChunk(type, data) {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([l, t, data, c]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB (24-bit, zero alpha)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', zlib.deflateSync(rgbRows, { level: 9 })),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'youcap-assets-'));

for (const asset of ASSETS) {
  const htmlPath = path.join(tmpDir, asset.name.replace('.png', '.html'));
  const rawPngPath = path.join(tmpDir, asset.name);
  const finalPath = path.join(outDir, asset.name);
  fs.writeFileSync(htmlPath, asset.html, 'utf8');

  const fileUrl = `file:///${htmlPath.replace(/\\/g, '/')}`;
  execFileSync(
    chromeBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      `--window-size=${asset.width},${asset.height}`,
      `--screenshot=${rawPngPath}`,
      fileUrl,
    ],
    { stdio: 'pipe' }
  );

  const rawBuf = fs.readFileSync(rawPngPath);
  const rgbBuf = stripPngAlpha(rawBuf);
  fs.writeFileSync(finalPath, rgbBuf);
  console.log(`Rendered ${asset.name} (${asset.width}x${asset.height}, ${(rgbBuf.length / 1024).toFixed(1)} KiB, 24-bit RGB PNG)`);
}

fs.copyFileSync(
  path.join(rootDir, 'apps', 'extension', 'public', 'icons', 'icon128.png'),
  path.join(outDir, 'store-icon-128x128.png')
);
fs.rmSync(tmpDir, { recursive: true, force: true });
console.log('All store assets written to store-assets/');
