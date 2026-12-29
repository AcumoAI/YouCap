<div align="center">

<img src="apps/extension/public/icons/icon128.png" alt="YouCap by Acumo AI" width="72" height="72" />

# YouCap by Acumo AI

**The fast, open-source, Bring-Your-Own-Storage (BYOK / BYOS) Loom alternative.**  
Record your screen, webcam, and mic — stream live directly to your own **Cloudflare R2** or **S3** bucket — and get a shareable link in **under 1 second**.

<p>
  <a href="https://github.com/AcumoAI/YouCap/actions/workflows/ci.yml">
    <img src="https://github.com/AcumoAI/YouCap/actions/workflows/ci.yml/badge.svg" alt="CI Status" />
  </a>
  <a href="https://github.com/AcumoAI/YouCap/actions/workflows/deploy-watch-worker.yml">
    <img src="https://github.com/AcumoAI/YouCap/actions/workflows/deploy-watch-worker.yml/badge.svg" alt="Watch Worker Deploy" />
  </a>
  <a href="https://github.com/AcumoAI/YouCap/releases">
    <img src="https://img.shields.io/github/v/release/AcumoAI/YouCap?color=3ECF8E&label=release&style=flat" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/browsers-Chrome%20%7C%20Edge%20%7C%20Brave%20%7C%20Arc-161616?style=flat&logo=googlechrome&logoColor=3ECF8E" alt="Chromium Browsers" />
  <a href="https://acumoai.com">
    <img src="https://img.shields.io/badge/built%20by-Acumo%20AI-161616?style=flat&labelColor=161616&color=3ECF8E" alt="Built by Acumo AI" />
  </a>
</p>

<p>
  <a href="#product-tour">Product Tour</a> •
  <a href="#youcap-vs-loom">Why YouCap?</a> •
  <a href="#quick-start">Quick Start</a> •
  <a href="#60-second-storage-setup">60-Sec R2 Setup</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#faq">FAQ</a> •
  <a href="https://youcap.acumo.workers.dev">Live Watch Service</a>
</p>

<br />

<img src="store-assets/promo-marquee-1400x560.png" alt="YouCap by Acumo AI — Own Every Recording" width="100%" />

</div>

---

## What is YouCap?

Most screen recorders lock your videos behind **5-minute time limits**, **25-video caps**, slow cloud processing, and **$15/month per seat** subscriptions.

**YouCap** flips that model on its head with **Bring Your Own Storage (BYOK / BYOS)**:

- **You connect your own free cloud bucket once** — like **Cloudflare R2** (*10 GB free every month, $0 bandwidth fees*), **AWS S3**, **Backblaze B2**, or any S3-compatible storage.
- **Your browser encodes and uploads live while you talk** — the instant you click **Stop**, your watch link is already copied and ready to paste in Slack, Teams, Discord, or email.
- **Zero middleman** — your API keys stay strictly on-device in `chrome.storage.local`, and **zero video bytes ever touch Acumo AI servers**.

> [!TIP]
> **New to cloud buckets?** Don't worry — YouCap includes a built-in **60-second guided setup** with Smart Paste (auto-detects your endpoint & bucket) and a one-click 4-step connection health check.

---

## Product Tour

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="store-assets/01-studio-recording-1280x800.png" alt="Studio Recording & Floating PiP Bubble" />
      <br />
      <strong>1. Studio Recording & Always-On-Top Webcam Bubble</strong><br />
      Record screen, window, or tab in crisp 1080p with a 3-2-1 countdown, live mic meter, Pause/Resume, Discard Take, and a floating Picture-in-Picture webcam bubble that stays visible over VS Code, Terminal, or slides.
    </td>
    <td width="50%" valign="top">
      <img src="store-assets/02-byos-storage-1280x800.png" alt="Bring Your Own Storage (Cloudflare R2 / S3)" />
      <br />
      <strong>2. Bring Your Own Storage (Zero SaaS Markup)</strong><br />
      Connect Cloudflare R2, AWS S3, Backblaze B2, or custom S3 in 60 seconds. Signed directly in your browser via Web Crypto AWS SigV4 with live Upload, Public Read, and Cleanup verification.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="store-assets/03-video-library-1280x800.png" alt="Zero-Login Video Library" />
      <br />
      <strong>3. Zero-Login Bucket Library</strong><br />
      No account required. Your bucket's lightweight <code>_index.json</code> catalog powers instant search, one-click link copy, inline rename, and full permanent deletion across devices.
    </td>
    <td width="50%" valign="top">
      <img src="store-assets/04-watch-page-1280x800.png" alt="Clean Watch Pages & Instant Previews" />
      <br />
      <strong>4. Clean Watch Pages & Instant Previews</strong><br />
      Share short <code>/v/&lt;id&gt;</code> links with rich Slack/Discord previews, adaptive HLS playback, 1x–2x speed controls, keyboard shortcuts, and <code>?t=</code> timestamp links.
    </td>
  </tr>
</table>

---

## YouCap vs. Loom

| Feature | YouCap by Acumo AI | Traditional Cloud Recorders (e.g. Loom) |
| :--- | :--- | :--- |
| **Monthly Subscription** | **&#36;0** *(use Cloudflare R2's 10 GB free tier)* | &#36;15+ / user / month |
| **Recording Length Limit** | **Unlimited** | 5-minute cap on free plan |
| **Video Library Limit** | **Unlimited** *(limited only by your bucket)* | 25-video cap on free plan |
| **Time to Shareable Link** | **`< 1 second`** *(streams live HLS while recording)* | Wait for upload + cloud transcoding |
| **Video Ownership & Privacy** | **100% yours** — zero video bytes touch our servers | Hosted on vendor's proprietary servers |
| **API Keys / Credentials** | Stored strictly in local browser (`chrome.storage.local`) | Account-bound SaaS lock-in |
| **Open Source & Self-Hostable** | **Yes** — full extension + Cloudflare Worker watch page | Closed source |

---

## Quick Start

Choose how you want to install **YouCap** (works on **Google Chrome**, **Microsoft Edge**, **Brave**, **Arc**, and any Chromium browser):

<details open>
<summary><strong>Option A — Install Pre-Built Release (Fastest, no Node.js needed)</strong></summary>

1. Download the latest `youcap-extension-v*.zip` from [**GitHub Releases**](https://github.com/AcumoAI/YouCap/releases) and unzip it.
2. Open `chrome://extensions` *(or `edge://extensions`)* in your browser.
3. Toggle **Developer mode** ON in the top-right corner.
4. Click **Load unpacked** and select the unzipped folder.
5. Pin **YouCap** to your toolbar and open **Settings → Storage** to connect your bucket!

</details>

<details>
<summary><strong>Option B — Build & Load From Source</strong></summary>

**Prerequisites:** Node.js 20+ and npm.

**macOS / Linux:**
```bash
git clone https://github.com/AcumoAI/YouCap.git
cd YouCap
npm install
npm run build
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/AcumoAI/YouCap.git
cd YouCap
npm.cmd install
npm.cmd run build
```

Then open `chrome://extensions` *(or `edge://extensions`)* → enable **Developer mode** → **Load unpacked** → select `apps/extension/dist`.

</details>

---

## 60-Second Storage Setup

<details open>
<summary><strong>Cloudflare R2 Setup (Recommended — 10 GB Free & $0 Egress)</strong></summary>

1. Open [Cloudflare Dashboard](https://dash.cloudflare.com/) → **R2 Object Storage** → **Create bucket** (e.g., `youcap-videos`).
2. Inside your bucket, go to **Settings → Public Development URL** → click **Enable** *(or connect a custom domain)* and copy the `https://pub-xxxx.r2.dev` URL.
3. Under **Settings → CORS Policy**, paste this JSON and save:
   ```json
   [
     {
       "AllowedOrigins": ["*"],
       "AllowedMethods": ["GET", "PUT", "DELETE", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
4. Go to **R2 → Manage R2 API Tokens → Create API token**:
   - **Permissions:** `Object Read & Write`
   - **Specify bucket(s):** Select *only* your `youcap-videos` bucket
   - Copy your **Access Key ID**, **Secret Access Key**, and **S3 Endpoint URL**.
5. Open YouCap **Settings → Storage**, paste your values *(Smart Paste automatically splits bucket names from pasted R2 URLs)*, and click **Test Connection** — all 4 checks should turn green!

</details>

<details>
<summary><strong>AWS S3, Backblaze B2 & Custom S3-Compatible Buckets</strong></summary>

| Provider | S3 Endpoint Format | Region Example | Notes |
| :--- | :--- | :--- | :--- |
| **Cloudflare R2** | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` | `auto` | 10 GB free/mo, zero egress fees |
| **AWS S3** | `https://s3.<region>.amazonaws.com` | `us-east-1` | Enable public read on prefix or CloudFront URL |
| **Backblaze B2** | `https://s3.<region>.backblazeb2.com` | `us-west-004` | Use S3-Compatible API Application Key |
| **MinIO / Self-Hosted** | `https://s3.yourdomain.com` | `us-east-1` | Requires HTTPS + CORS `GET, PUT, DELETE, HEAD` |

> [!NOTE]
> When using a custom S3 endpoint outside `*.r2.cloudflarestorage.com`, YouCap requests an optional host permission only for that domain when you click **Test Connection**.

</details>

---

## Architecture

YouCap is engineered to be **zero-knowledge for your media and credentials**:

```mermaid
flowchart LR
    subgraph Browser["Your Browser (YouCap MV3 Extension)"]
        A["Screen + Webcam + Mic"] --> B["WebCodecs H.264 / AAC\n4s CMAF fMP4 Muxer"]
        B --> C["OPFS Crash-Safe\nLocal Buffer"]
        C --> D["Web Crypto AWS SigV4\n(Keys stay in chrome.storage.local)"]
    end

    subgraph Bucket["Your Cloud Bucket (Cloudflare R2 / S3)"]
        E["init.mp4 + seg-00001.m4s\n+ index.m3u8 + _index.json"]
    end

    subgraph Watch["Watch Service (Cloudflare Worker + D1)"]
        F["~250-byte pointer only:\nshort_id → public manifest URL"]
    end

    D -- "Direct HTTPS PUT\n(100% of video bytes)" --> E
    B -. "Optional metadata pointer\non Stop" .-> F
    G["Viewer opens /v/abc123"] --> F
    G -- "Streams HLS directly\nfrom your bucket" --> E
```

### Under the Hood

| Layer | Technology | Why |
| :--- | :--- | :--- |
| **Video & Audio Encoding** | **WebCodecs** (`avc1.42e02a` realtime H.264 + `mp4a.40.2` AAC) | Hardware-accelerated, zero B-frame latency, smooth 1080p/720p capture |
| **Container & Streaming** | Client-side **4s CMAF / fMP4 HLS v7** (`init.mp4` + `.m4s` + `index.m3u8`) | Instant `< 1s` shareable links — uploads happen live while recording |
| **Crash Recovery** | **OPFS** (Origin Private File System) + exponential upload retries | Survives Wi-Fi drops without losing segments |
| **Webcam Bubble** | **Document Picture-in-Picture API** + GPU 2D canvas compositor | Stays floating above VS Code, Terminal, and desktop apps |
| **Direct Cloud Auth** | Zero-dependency **Web Crypto AWS SigV4** (`packages/shared`) | Zero backend proxy — keys never leave your device |
| **Watch Page & Short Links** | **Cloudflare Workers + D1** (`apps/watch-worker`) | Instant global edge playback, `hls.js` + native Safari HLS, `?t=` timestamps |

---

## Monorepo Structure

```text
YouCap/
├── packages/shared/         # Shared types, zero-dep Web Crypto AWS SigV4 S3 client, HLS v7 playlist builder + unit tests
├── apps/extension/          # Chrome/Edge MV3 Extension (Popup, Settings & Library Console, WebCodecs Studio, PiP Bubble)
├── apps/watch-worker/       # Cloudflare Worker + D1 Watch Page (/v/:id, /, /privacy, /health, /api/videos)
├── scripts/                 # Store .zip packager (package-extension.mjs) & store media generator
├── store-assets/            # Ready-to-publish Chrome Web Store & Edge Add-ons screenshots, logos, and promo tiles
└── .github/workflows/       # CI checks, Cloudflare Watch Worker auto-deploy, and Extension release workflow
```

---

## Development & Self-Hosting

<details>
<summary><strong>Local Development Commands</strong></summary>

```bash
# Install dependencies across all workspaces
npm install

# Run shared unit tests (SigV4 signing, HLS manifest builder, key helpers)
npm test

# Typecheck all 3 workspaces (shared, extension, watch-worker)
npm run typecheck

# Build extension (watch mode during dev)
npm run dev:ext

# Run local Cloudflare Watch Worker + D1 at http://localhost:8787
npm run db:migrate:local -w apps/watch-worker
npm run dev:watch

# Build a clean, sourcemap-free store .zip in release/
VITE_WATCH_BASE_URL="https://youcap.acumo.workers.dev" npm run package:ext
```

*(On Windows PowerShell, use `npm.cmd` and `npx.cmd` if script execution policy blocks `npm.ps1`.)*

</details>

<details>
<summary><strong>Self-Host Your Own Watch Worker (Cloudflare Workers + D1)</strong></summary>

By default, YouCap uses Acumo AI's free hosted watch service at `https://youcap.acumo.workers.dev` *(storing only ~250-byte metadata pointers)*. You can point YouCap to your own Watch Worker anytime in **Settings → Watch Service**, or deploy your own in 3 commands:

```bash
cd apps/watch-worker

# 1. Create your D1 database and paste the database_id into wrangler.jsonc
npx wrangler d1 create youcap-watch

# 2. Apply the 1-table schema migration remotely
npx wrangler d1 migrations apply youcap-watch --remote

# 3. Deploy to your Cloudflare account
npx wrangler deploy
```

#### Automated CI/CD (Included in `.github/workflows/`)
- **`ci.yml`** — Tests, typechecks, extension zip packaging, and `wrangler deploy --dry-run` on every push & PR.
- **`deploy-watch-worker.yml`** — Auto-migrates D1 and deploys `apps/watch-worker` on pushes to `main` once you add GitHub Secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (*Workers Scripts: Edit* + *D1: Edit*).
- **`release-extension.yml`** — Pushing any `v*` tag builds the extension with `vars.WATCH_BASE_URL` and attaches the store-ready `.zip` to a GitHub Release.

</details>

---

## FAQ

<details>
<summary><strong>Do my videos or storage keys ever touch Acumo AI servers?</strong></summary>

**No.** Your R2/S3 Access Key ID and Secret Access Key are stored exclusively in `chrome.storage.local` on your machine. Every video segment is signed locally using Web Crypto AWS SigV4 and uploaded directly from your browser to your bucket. The optional Watch Worker only receives the public `index.m3u8` URL and title to create a short `/v/<id>` link. Read our full [Privacy Policy](https://youcap.acumo.workers.dev/privacy).

</details>

<details>
<summary><strong>How much does Cloudflare R2 actually cost?</strong></summary>

Cloudflare R2 includes **10 GB of storage per month**, **1 million write operations**, **10 million read operations**, and **$0 egress/bandwidth fees** on the free tier. At ~3.5 Mbps (1080p), 10 GB holds roughly **6.5 hours of active 1080p recordings** completely free — and deleting old clips frees space immediately.

</details>

<details>
<summary><strong>How do I completely delete a recording?</strong></summary>

Open **YouCap → Library** and click **Delete** on any clip. YouCap deletes every HLS segment (`init.mp4`, `.m4s`, `index.m3u8`, `meta.json`, thumbnail) from your bucket, updates `_index.json`, and deletes the short-link record from the Watch Service using its per-video `manageSecret`.

</details>

<details>
<summary><strong>What is the difference between the Floating PiP Bubble and Baking the Webcam into the video?</strong></summary>

- **Floating PiP Bubble**: Shows your live webcam + recording timer/controls on top of all desktop windows (VS Code, Terminal, slides) so you can see yourself and control Pause/Stop while presenting.
- **Bake Webcam into Video**: Composites a crisp circular webcam overlay directly into the recorded video frames (auto-adjusted on full-screen capture so you never get a double bubble).

</details>

<details>
<summary><strong>Which browsers are supported?</strong></summary>

Any Chromium browser supporting MV3 + WebCodecs + OPFS — including **Google Chrome**, **Microsoft Edge**, **Brave**, **Arc**, and **Opera**.

</details>

---

## Contributing

Contributions, bug reports, and feature ideas are welcome!

1. Fork the repo and create a feature branch (`git checkout -b feat/your-idea`).
2. Run `npm test && npm run typecheck` before opening a Pull Request.
3. Open an issue or PR at [github.com/AcumoAI/YouCap](https://github.com/AcumoAI/YouCap/issues).

---

<div align="center">

### Built by [Acumo AI](https://acumoai.com)

*Engineering infrastructure for the ambitious. We build systems that endure.*

[Website](https://acumoai.com) • [Watch Service](https://youcap.acumo.workers.dev) • [Privacy Policy](https://youcap.acumo.workers.dev/privacy) • [Contact](mailto:hello@acumoai.com)

</div>
