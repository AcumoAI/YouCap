# OpenReel — BYOS Live HLS Screen Recorder

A fast, zero-bloat Loom alternative built as a Chrome MV3 Extension + lightweight Cloudflare Worker watch page.

- **Bring Your Own Storage (BYOS)**: Streams directly to your own **Cloudflare R2** (10 GB free, zero egress) or any S3-compatible bucket (AWS S3, Backblaze B2, MinIO) using Web Crypto AWS SigV4.
- **Instant Share Links (`< 1s` on Stop)**: Encodes H.264/AAC via WebCodecs into 4-second CMAF/fMP4 HLS segments, buffers to local OPFS for offline/crash recovery, and uploads live while you record.
- **GPU Webcam Compositor**: Composites Screen / Window / Tab + a crisp circular webcam bubble inside the extension so it works seamlessly over VS Code, Terminal, and desktop apps.
- **Zero-Login Library**: Each video writes a tiny `meta.json` inside your bucket — any browser with your bucket credentials automatically syncs your library.
- **Lightweight Edge Watch Page**: Cloudflare Worker + D1 stores only tiny metadata rows (`shortId -> manifestUrl`) for clean `/v/<id>` links and Slack/Discord OpenGraph previews. Zero video bytes ever touch the watch server.

## Monorepo Layout

```
packages/shared      # Types, Web Crypto AWS SigV4 S3 client, HLS v7 manifest builder
apps/extension       # Chrome MV3 Extension (Popup, R2 Setup Wizard, WebCodecs Live HLS Recorder)
apps/watch-worker    # Cloudflare Worker + D1 Watch Page & Short-Link API
```

## Quick Start

### 1. Install & Build
```powershell
npm.cmd install
npm.cmd run build
```

### 2. Load the Chrome Extension
1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select `apps/extension/dist`
4. Complete the **Storage Setup** page (paste your Cloudflare R2 credentials + CORS policy and click **Test Connection**)

### 3. Run the Hosted Watch Worker Locally
```powershell
npm.cmd run db:migrate:local -w apps/watch-worker
npm.cmd run dev:watch
```
The local watch service runs at `http://localhost:8787`.

### 4. Deploy the Watch Worker to Cloudflare
1. Create a D1 database: `npx.cmd wrangler d1 create openreel-watch` (run inside `apps/watch-worker`)
2. Put the returned `database_id` into `apps/watch-worker/wrangler.jsonc`
3. Apply remote migrations: `npm.cmd run db:migrate:remote -w apps/watch-worker`
4. Deploy: `npm.cmd run deploy -w apps/watch-worker`
