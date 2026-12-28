# YouCap by Acumo AI — BYOS Live HLS Screen Recorder

A fast, zero-bloat Loom alternative built by **[Acumo AI](https://acumoai.com)** (*"Engineering infrastructure for the ambitious"*) as a Chrome MV3 Extension + lightweight Cloudflare Worker watch page.

- **Bring Your Own Storage (BYOS)**: Streams directly to your own **Cloudflare R2** (10 GB free, zero egress) or any S3-compatible bucket (AWS S3, Backblaze B2, MinIO) using Web Crypto AWS SigV4.
- **Instant Share Links (`< 1s` on Stop)**: Encodes H.264/AAC via WebCodecs into 4-second CMAF/fMP4 HLS segments, buffers to local OPFS for offline/crash recovery, and uploads live while you record.
- **Loom-Style Webcam Overlay & Studio Controls**: Live mic meter, 3–2–1 countdown, Pause/Resume, Discard Take (cleans up R2 chunks), Floating PiP bubble over VS Code/desktop apps, and circular webcam compositing.
- **Zero-Login Library**: Maintains a fast `_index.json` catalog inside your bucket + local browser cache with full Search, Rename, and Delete (syncing both R2 and Watch Worker short links).
- **Lightweight Edge Watch Page**: Cloudflare Worker + D1 stores only ~250-byte metadata pointers (`shortId → manifestUrl`) for clean `/v/<id>` links, `?t=` timestamp sharing, `/privacy`, and Slack/Discord OpenGraph previews. Zero video bytes or API keys ever touch the watch server.

## Monorepo Layout

```text
packages/shared      # Types, Web Crypto AWS SigV4 S3 client, HLS v7 manifest builder
apps/extension       # Chrome MV3 Extension (Popup, Settings/Library Console, WebCodecs Studio)
apps/watch-worker    # Cloudflare Worker + D1 Watch Page, Short-Link API & /privacy
scripts/             # Cross-platform Chrome Web Store .zip packager
.github/workflows/   # CI checks, Cloudflare Watch Worker auto-deploy, Extension release pipeline
```

## Quick Start (Local Development)

### 1. Install & Build
```powershell
npm.cmd install
npm.cmd run build
```

### 2. Load the Chrome Extension
1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** and select `apps/extension/dist`
4. Open **Settings → Storage**, follow the 60-Second R2 Guide, and click **Test Connection**

### 3. Run the Watch Worker Locally
```powershell
npm.cmd run db:migrate:local -w apps/watch-worker
npm.cmd run dev:watch
```
The local watch service runs at `http://localhost:8787` (`/`, `/v/<id>`, `/privacy`, `/health`).

### 4. Build a Production Chrome Web Store `.zip`
```powershell
$env:VITE_WATCH_BASE_URL="https://your-watch-worker-url"
npm.cmd run package:ext
```
Outputs a lean, sourcemap-free zip at `release/youcap-extension-v<version>.zip`.

---

## CI/CD Setup (GitHub Actions)

Three workflows live under `.github/workflows/`:

1. **`ci.yml`** (every push & PR to `main`): Runs shared unit tests, full workspace typecheck, Chrome extension zip packaging (uploaded as an artifact), and `wrangler deploy --dry-run`.
2. **`deploy-watch-worker.yml`** (push to `main` changing `apps/watch-worker` or `packages/shared`): Applies remote D1 migrations and deploys the Cloudflare Watch Worker automatically.
3. **`release-extension.yml`** (tag push `v*`, e.g. `git tag v0.1.0 && git push --tags`): Builds with `vars.WATCH_BASE_URL`, attaches the store-ready `.zip` to a GitHub Release, and optionally auto-publishes to Chrome Web Store.

### Required One-Time Setup Before Enabling Auto-Deploy
1. **Create your Cloudflare D1 database** once:
   ```powershell
   npx.cmd wrangler d1 create youcap-watch
   ```
   Paste the returned `database_id` into `apps/watch-worker/wrangler.jsonc`.
2. **Add GitHub Repository Secrets** (`Settings → Secrets and variables → Actions → Secrets`):
   - `CLOUDFLARE_API_TOKEN` — Cloudflare API token with **Workers Scripts: Edit** and **D1: Edit** permissions
   - `CLOUDFLARE_ACCOUNT_ID` — Your Cloudflare Account ID
   - *(Optional for automatic Chrome Web Store publishing on `v*` tags)*: `CHROME_EXTENSION_ID`, `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`
3. **Add GitHub Repository Variable** (`Settings → Secrets and variables → Actions → Variables`):
   - `WATCH_BASE_URL` — Your live deployed Watch Worker URL (e.g. `https://watch.youcap.dev` or `https://youcap-watch.<subdomain>.workers.dev`)
