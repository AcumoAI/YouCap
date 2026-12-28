import React, { useEffect, useState } from 'react';
import type { ExtensionSettings, S3StorageConfig, StorageProvider } from '@youcap/shared';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  testStorageConnection,
  type ConnectionCheckStep,
} from '../lib/storage';

type SettingsSection = 'storage' | 'cors' | 'watch' | 'defaults';

const RECOMMENDED_CORS_JSON = JSON.stringify(
  [
    {
      AllowedOrigins: ['*'],
      AllowedMethods: ['GET', 'PUT', 'DELETE', 'HEAD'],
      AllowedHeaders: ['*'],
      ExposeHeaders: ['ETag'],
      MaxAgeSeconds: 3600,
    },
  ],
  null,
  2
);

const PROVIDERS: Array<{
  id: StorageProvider;
  label: string;
  endpointHint: string;
  region: string;
}> = [
  { id: 'r2', label: 'Cloudflare R2', endpointHint: 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com', region: 'auto' },
  { id: 's3', label: 'AWS S3', endpointHint: 'https://s3.us-east-1.amazonaws.com', region: 'us-east-1' },
  { id: 'b2', label: 'Backblaze B2', endpointHint: 'https://s3.us-west-004.backblazeb2.com', region: 'us-west-004' },
  { id: 'custom', label: 'Custom S3', endpointHint: 'https://s3.yourdomain.com', region: 'us-east-1' },
];

export function Options() {
  const [section, setSection] = useState<SettingsSection>('storage');
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);

  const [provider, setProvider] = useState<StorageProvider>('r2');
  const [endpoint, setEndpoint] = useState('');
  const [region, setRegion] = useState('auto');
  const [bucket, setBucket] = useState('');
  const [accessKeyId, setAccessKeyId] = useState('');
  const [secretAccessKey, setSecretAccessKey] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [publicBaseUrl, setPublicBaseUrl] = useState('');
  const [keyPrefix, setKeyPrefix] = useState('youcap');

  const [watchUrl, setWatchUrl] = useState('http://localhost:8787');
  const [watchEnabled, setWatchEnabled] = useState(true);

  const [defaultQuality, setDefaultQuality] = useState<'1080p' | '720p'>('1080p');
  const [defaultFps, setDefaultFps] = useState<30 | 60>(30);

  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [testing, setTesting] = useState(false);
  const [checkSteps, setCheckSteps] = useState<ConnectionCheckStep[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeProvider = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0]!;

  useEffect(() => {
    void loadSettings().then((s) => {
      setSettings(s);
      if (s.storage) {
        setProvider(s.storage.provider);
        setEndpoint(s.storage.endpoint);
        setRegion(s.storage.region);
        setBucket(s.storage.bucket);
        setAccessKeyId(s.storage.accessKeyId);
        setSecretAccessKey(s.storage.secretAccessKey);
        setPublicBaseUrl(s.storage.publicBaseUrl);
        setKeyPrefix(s.storage.keyPrefix ?? 'youcap');
      }
      setWatchUrl(s.watchService.baseUrl);
      setWatchEnabled(s.watchService.enabled);
      setDefaultQuality(s.defaultQuality);
      setDefaultFps(s.defaultFps);
    });
  }, []);

  const buildStorageConfig = (): S3StorageConfig => ({
    provider,
    endpoint: endpoint.trim(),
    region: region.trim() || 'auto',
    bucket: bucket.trim(),
    accessKeyId: accessKeyId.trim(),
    secretAccessKey: secretAccessKey.trim(),
    publicBaseUrl: publicBaseUrl.trim(),
    keyPrefix: keyPrefix.trim() || 'youcap',
  });

  const ensureOriginPermissions = async (cfg: S3StorageConfig) => {
    const origins: string[] = [];
    for (const raw of [cfg.endpoint, cfg.publicBaseUrl]) {
      try {
        const u = new URL(raw);
        origins.push(`${u.origin}/*`);
      } catch {
        // Ignore invalid URL
      }
    }
    if (origins.length > 0 && chrome.permissions?.request) {
      await chrome.permissions.request({ origins }).catch(() => {});
    }
  };

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    const hasStorageFields = Boolean(endpoint.trim() && bucket.trim() && accessKeyId.trim() && secretAccessKey.trim());
    const cfg = hasStorageFields ? buildStorageConfig() : settings.storage;
    if (cfg) {
      await ensureOriginPermissions(cfg);
    }
    const updated: ExtensionSettings = {
      ...settings,
      storage: cfg,
      watchService: {
        baseUrl: watchUrl.trim(),
        enabled: watchEnabled,
      },
      defaultQuality,
      defaultFps,
    };
    await saveSettings(updated);
    setSettings(updated);
    setSaving(false);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const handleTest = async () => {
    setTesting(true);
    setCheckSteps([]);
    const cfg = buildStorageConfig();
    await ensureOriginPermissions(cfg);
    const steps = await testStorageConnection(cfg);
    setCheckSteps(steps);
    setTesting(false);
  };

  const copyText = (id: string, value: string) => {
    if (!value) return;
    void navigator.clipboard.writeText(value);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 1400);
  };

  const switchProvider = (p: StorageProvider) => {
    setProvider(p);
    const meta = PROVIDERS.find((item) => item.id === p);
    if (meta) setRegion(meta.region);
  };

  const sectionLabel: Record<SettingsSection, string> = {
    storage: 'Storage',
    cors: 'CORS & Diagnostics',
    watch: 'Watch Service',
    defaults: 'Capture Defaults',
  };

  return (
    <div className="app-shell">
      {/* Left Icon Rail */}
      <aside className="icon-rail">
        <div className="rail-logo" title="YouCap">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="5" fill="currentColor" />
            <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2" strokeOpacity="0.6" />
          </svg>
        </div>
        <button
          className="rail-btn"
          title="Open Recording Studio"
          onClick={() => void chrome.runtime.sendMessage({ type: 'OPEN_RECORDER' })}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="2" y="4" width="15" height="16" rx="2" />
            <path d="M17 9l5-3v12l-5-3z" />
          </svg>
        </button>
        <button
          className={`rail-btn ${section === 'storage' || section === 'cors' ? 'active' : ''}`}
          title="Storage Configuration"
          onClick={() => setSection('storage')}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <ellipse cx="12" cy="5" rx="9" ry="3" />
            <path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5" />
            <path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3" />
          </svg>
        </button>
        <button
          className={`rail-btn ${section === 'watch' ? 'active' : ''}`}
          title="Watch Service"
          onClick={() => setSection('watch')}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="12" r="10" />
            <polygon points="10 8 16 12 10 16 10 8" />
          </svg>
        </button>
        <div className="rail-spacer" />
        <button
          className={`rail-btn ${section === 'defaults' ? 'active' : ''}`}
          title="Capture Defaults"
          onClick={() => setSection('defaults')}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </aside>

      {/* Secondary Navigation Sidebar */}
      <nav className="nav-sidebar">
        <div className="sidebar-header">Settings</div>
        <div className="sidebar-scroll">
          <div className="nav-group">
            <div className="nav-group-label">Workspace</div>
            <button
              className="nav-item"
              onClick={() => void chrome.runtime.sendMessage({ type: 'OPEN_RECORDER' })}
            >
              <span>Recording Studio</span>
              <span style={{ color: 'var(--text-muted)' }}>↗</span>
            </button>
            <button
              className={`nav-item ${section === 'defaults' ? 'active' : ''}`}
              onClick={() => setSection('defaults')}
            >
              <span>Capture Defaults</span>
            </button>
          </div>

          <div className="nav-divider" />

          <div className="nav-group">
            <div className="nav-group-label">Configuration</div>
            <button
              className={`nav-item ${section === 'storage' ? 'active' : ''}`}
              onClick={() => setSection('storage')}
            >
              <span>Storage</span>
              {settings.storage && <span className="tag tag-accent">R2</span>}
            </button>
            <button
              className={`nav-item ${section === 'cors' ? 'active' : ''}`}
              onClick={() => setSection('cors')}
            >
              <span>CORS &amp; Diagnostics</span>
            </button>
            <button
              className={`nav-item ${section === 'watch' ? 'active' : ''}`}
              onClick={() => setSection('watch')}
            >
              <span>Watch Service</span>
            </button>
          </div>
        </div>
      </nav>

      {/* Main Content Area */}
      <div className="main-pane">
        <header className="top-bar">
          <div className="breadcrumbs">
            <span>YouCap</span>
            <span className="tag">BYOS</span>
            <span className="crumb-sep">/</span>
            <span>{bucket || 'unconfigured-bucket'}</span>
            <span className="crumb-sep">/</span>
            <span className="crumb-current">{sectionLabel[section]}</span>
          </div>
          <div className="row">
            <a
              className="btn btn-sm"
              href="https://github.com/AcumoAI/YouCap"
              target="_blank"
              rel="noopener noreferrer"
              style={{ textDecoration: 'none' }}
            >
              GitHub ↗
            </a>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => void chrome.runtime.sendMessage({ type: 'OPEN_RECORDER' })}
            >
              Open Studio
            </button>
          </div>
        </header>

        <main className="content-scroll">
          <div className="content-inner">
            {section === 'storage' && (
              <form onSubmit={(e) => void handleSave(e)}>
                {/* Section 1: S3 Connection */}
                <div className="section-block">
                  <div className="section-header-row">
                    <div>
                      <h1 className="section-heading">Storage Settings</h1>
                      <p className="section-desc">
                        Connect your own S3-compatible bucket. Keys stay strictly inside local browser storage.
                      </p>
                    </div>
                    <div className="seg-group">
                      {PROVIDERS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className={`seg-item ${provider === p.id ? 'active' : ''}`}
                          onClick={() => switchProvider(p.id)}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="panel">
                    <div className="panel-body">
                      <div className="form-row">
                        <div className="form-label">
                          Endpoint
                          <span className="form-label-sub">Base S3 API host without bucket path</span>
                        </div>
                        <div className="form-control">
                          <div className="input-group">
                            <input
                              className="input input-mono"
                              required
                              placeholder={activeProvider.endpointHint}
                              value={endpoint}
                              onChange={(e) => setEndpoint(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn"
                              onClick={() => copyText('endpoint', endpoint)}
                            >
                              {copiedKey === 'endpoint' ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="form-row">
                        <div className="form-label">Region</div>
                        <div className="form-control">
                          <input
                            className="input input-mono"
                            style={{ maxWidth: 240 }}
                            required
                            placeholder={activeProvider.region}
                            value={region}
                            onChange={(e) => setRegion(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="form-row">
                        <div className="form-label">
                          Bucket Name
                          <span className="form-label-sub">Must match your scoped API token</span>
                        </div>
                        <div className="form-control">
                          <input
                            className="input input-mono"
                            required
                            placeholder="youcap-videos"
                            value={bucket}
                            onChange={(e) => setBucket(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="form-row">
                        <div className="form-label">
                          Public Base URL
                          <span className="form-label-sub">Public Development URL or Custom Domain</span>
                        </div>
                        <div className="form-control">
                          <div className="input-group">
                            <input
                              className="input input-mono"
                              required
                              placeholder="https://pub-xxxx.r2.dev"
                              value={publicBaseUrl}
                              onChange={(e) => setPublicBaseUrl(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn"
                              onClick={() => copyText('public', publicBaseUrl)}
                            >
                              {copiedKey === 'public' ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                          <div className="field-help">
                            Viewers stream HLS segments directly from this URL with zero egress fees on R2.
                          </div>
                        </div>
                      </div>

                      <div className="form-row">
                        <div className="form-label">
                          Folder Prefix
                          <span className="form-label-sub">Optional object key prefix</span>
                        </div>
                        <div className="form-control">
                          <input
                            className="input input-mono"
                            style={{ maxWidth: 240 }}
                            placeholder="youcap"
                            value={keyPrefix}
                            onChange={(e) => setKeyPrefix(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 2: S3 Access Keys */}
                <div className="section-block">
                  <div className="section-header-row">
                    <div>
                      <h2 className="section-heading">S3 Access Keys</h2>
                      <p className="section-desc">
                        Use a bucket-scoped token with Object Read &amp; Write permissions only.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn"
                      disabled={testing || !endpoint || !bucket || !accessKeyId || !secretAccessKey}
                      onClick={() => void handleTest()}
                    >
                      {testing ? 'Testing…' : 'Test Connection'}
                    </button>
                  </div>

                  <div className="panel">
                    <div className="panel-body">
                      <div className="form-row">
                        <div className="form-label">Access Key ID</div>
                        <div className="form-control">
                          <input
                            className="input input-mono"
                            required
                            placeholder="32-char S3 Access Key ID"
                            value={accessKeyId}
                            onChange={(e) => setAccessKeyId(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="form-row">
                        <div className="form-label">Secret Access Key</div>
                        <div className="form-control">
                          <div className="input-group">
                            <input
                              className="input input-mono"
                              type={showSecret ? 'text' : 'password'}
                              required
                              placeholder="64-char S3 Secret Access Key"
                              value={secretAccessKey}
                              onChange={(e) => setSecretAccessKey(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn"
                              onClick={() => setShowSecret((v) => !v)}
                            >
                              {showSecret ? 'Hide' : 'Show'}
                            </button>
                          </div>
                        </div>
                      </div>

                      {checkSteps.length > 0 && (
                        <div style={{ marginTop: 18 }}>
                          <div className="panel">
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>Check</th>
                                  <th>Status</th>
                                  <th>Details</th>
                                </tr>
                              </thead>
                              <tbody>
                                {checkSteps.map((step) => (
                                  <tr key={step.name}>
                                    <td className="primary">{step.name}</td>
                                    <td>
                                      <span className={`tag ${step.ok ? 'tag-accent' : 'tag-rec'}`}>
                                        {step.ok ? 'Passed' : 'Failed'}
                                      </span>
                                    </td>
                                    <td className="mono" style={{ fontSize: 11.5, wordBreak: 'break-word' }}>
                                      {step.detail}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="panel-footer">
                      <span className="muted" style={{ fontSize: 12 }}>
                        Stored locally in <span className="mono">chrome.storage.local</span> — never transmitted to YouCap servers.
                      </span>
                      <div className="row">
                        <button type="submit" className="btn btn-primary" disabled={saving}>
                          {saving ? 'Saving…' : savedToast ? 'Saved ✓' : 'Save'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </form>
            )}

            {section === 'cors' && (
              <div className="section-block">
                <div className="section-header-row">
                  <div>
                    <h1 className="section-heading">CORS Policy &amp; Diagnostics</h1>
                    <p className="section-desc">
                      Required on your R2/S3 bucket so viewers can stream HLS segments directly in the browser.
                    </p>
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="btn"
                      onClick={() => copyText('cors', RECOMMENDED_CORS_JSON)}
                    >
                      {copiedKey === 'cors' ? 'Copied JSON ✓' : 'Copy Policy JSON'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={testing || !endpoint || !bucket || !accessKeyId || !secretAccessKey}
                      onClick={() => void handleTest()}
                    >
                      {testing ? 'Running Checks…' : 'Run Connection Test'}
                    </button>
                  </div>
                </div>

                <div className="panel" style={{ marginBottom: 20 }}>
                  <div className="panel-body" style={{ paddingBottom: 12 }}>
                    <div className="callout-title">Cloudflare Dashboard Path</div>
                    <div className="callout-sub">
                      R2 Object Storage → Select your bucket → Settings → CORS Policy → Paste JSON below and Save.
                    </div>
                  </div>
                  <pre className="code-block">{RECOMMENDED_CORS_JSON}</pre>
                </div>

                {checkSteps.length > 0 && (
                  <div className="panel">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Diagnostic Step</th>
                          <th>Result</th>
                          <th>Output</th>
                        </tr>
                      </thead>
                      <tbody>
                        {checkSteps.map((step) => (
                          <tr key={step.name}>
                            <td className="primary">{step.name}</td>
                            <td>
                              <span className={`tag ${step.ok ? 'tag-accent' : 'tag-rec'}`}>
                                {step.ok ? 'Passed' : 'Failed'}
                              </span>
                            </td>
                            <td className="mono" style={{ fontSize: 11.5 }}>{step.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {section === 'watch' && (
              <div className="section-block">
                <div className="section-header-row">
                  <div>
                    <h1 className="section-heading">Watch Service</h1>
                    <p className="section-desc">
                      Maps short share links (<span className="mono">/v/&lt;id&gt;</span>) to your public R2 manifest with OpenGraph previews.
                    </p>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-body">
                    <div className="form-row">
                      <div className="form-label">
                        Enable Short Links
                        <span className="form-label-sub">Fallback uses raw .m3u8 URL if disabled</span>
                      </div>
                      <div className="form-control" style={{ paddingTop: 6 }}>
                        <label
                          className={`switch-row ${watchEnabled ? 'active' : ''}`}
                          onClick={() => setWatchEnabled((v) => !v)}
                        >
                          <span className={`switch ${watchEnabled ? 'checked' : ''}`} />
                          <span>{watchEnabled ? 'Enabled' : 'Disabled'}</span>
                        </label>
                      </div>
                    </div>

                    <div className="form-row">
                      <div className="form-label">Watch Worker Base URL</div>
                      <div className="form-control">
                        <input
                          className="input input-mono"
                          disabled={!watchEnabled}
                          placeholder="https://watch.youcap.dev"
                          value={watchUrl}
                          onChange={(e) => setWatchUrl(e.target.value)}
                        />
                        <div className="field-help">
                          Zero video bytes or bucket credentials are ever sent to the Watch Worker.
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="panel-footer">
                    <span className="muted" style={{ fontSize: 12 }}>
                      Point this to your deployed Cloudflare Worker or local dev server.
                    </span>
                    <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSave()}>
                      {saving ? 'Saving…' : savedToast ? 'Saved ✓' : 'Save'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {section === 'defaults' && (
              <div className="section-block">
                <div className="section-header-row">
                  <div>
                    <h1 className="section-heading">Capture Defaults</h1>
                    <p className="section-desc">
                      Default WebCodecs encoding preset when opening YouCap Studio.
                    </p>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-body">
                    <div className="form-row">
                      <div className="form-label">Resolution</div>
                      <div className="form-control">
                        <div className="seg-group">
                          {(['1080p', '720p'] as const).map((q) => (
                            <button
                              key={q}
                              type="button"
                              className={`seg-item ${defaultQuality === q ? 'active' : ''}`}
                              onClick={() => setDefaultQuality(q)}
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="form-row">
                      <div className="form-label">Frame Rate</div>
                      <div className="form-control">
                        <div className="seg-group">
                          {([30, 60] as const).map((rate) => (
                            <button
                              key={rate}
                              type="button"
                              className={`seg-item ${defaultFps === rate ? 'active' : ''}`}
                              onClick={() => setDefaultFps(rate)}
                            >
                              {rate} FPS
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="panel-footer">
                    <span className="muted" style={{ fontSize: 12 }}>
                      Applied automatically on your next recording session.
                    </span>
                    <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSave()}>
                      {saving ? 'Saving…' : savedToast ? 'Saved ✓' : 'Save'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
