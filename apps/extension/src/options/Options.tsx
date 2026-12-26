import React, { useEffect, useState } from 'react';
import type { ExtensionSettings, S3StorageConfig, StorageProvider } from '@openreel/shared';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  testStorageConnection,
  type ConnectionCheckStep,
} from '../lib/storage';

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

const PROVIDER_DEFAULTS: Record<StorageProvider, { endpointHint: string; region: string }> = {
  r2: { endpointHint: 'https://<ACCOUNT_ID>.r2.cloudflarestorage.com', region: 'auto' },
  s3: { endpointHint: 'https://s3.us-east-1.amazonaws.com', region: 'us-east-1' },
  b2: { endpointHint: 'https://s3.us-west-004.backblazeb2.com', region: 'us-west-004' },
  custom: { endpointHint: 'https://minio.example.com', region: 'us-east-1' },
};

export function Options() {
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [provider, setProvider] = useState<StorageProvider>('r2');
  const [endpoint, setEndpoint] = useState('');
  const [region, setRegion] = useState('auto');
  const [bucket, setBucket] = useState('');
  const [accessKeyId, setAccessKeyId] = useState('');
  const [secretAccessKey, setSecretAccessKey] = useState('');
  const [publicBaseUrl, setPublicBaseUrl] = useState('');
  const [keyPrefix, setKeyPrefix] = useState('openreel');
  const [watchUrl, setWatchUrl] = useState('http://localhost:8787');
  const [watchEnabled, setWatchEnabled] = useState(true);

  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [testing, setTesting] = useState(false);
  const [checkSteps, setCheckSteps] = useState<ConnectionCheckStep[]>([]);
  const [corsCopied, setCorsCopied] = useState(false);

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
        setKeyPrefix(s.storage.keyPrefix ?? 'openreel');
      }
      setWatchUrl(s.watchService.baseUrl);
      setWatchEnabled(s.watchService.enabled);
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
    keyPrefix: keyPrefix.trim() || 'openreel',
  });

  const ensureOriginPermissions = async (cfg: S3StorageConfig) => {
    const origins: string[] = [];
    for (const raw of [cfg.endpoint, cfg.publicBaseUrl]) {
      try {
        const u = new URL(raw);
        origins.push(`${u.origin}/*`);
      } catch {
        // Ignore invalid URL; fetch step will report it
      }
    }
    if (origins.length > 0 && chrome.permissions?.request) {
      await chrome.permissions.request({ origins }).catch(() => {});
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const cfg = buildStorageConfig();
    await ensureOriginPermissions(cfg);
    const updated: ExtensionSettings = {
      ...settings,
      storage: cfg,
      watchService: {
        baseUrl: watchUrl.trim(),
        enabled: watchEnabled,
      },
    };
    await saveSettings(updated);
    setSettings(updated);
    setSaving(false);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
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

  const switchProvider = (p: StorageProvider) => {
    setProvider(p);
    setRegion(PROVIDER_DEFAULTS[p].region);
  };

  return (
    <div className="container">
      <div className="header">
        <div className="brand">
          <span className="brand-dot" />
          OpenReel — BYOS Storage Setup
        </div>
        <button
          className="btn btn-primary"
          onClick={() => void chrome.runtime.sendMessage({ type: 'OPEN_RECORDER' })}
        >
          Launch Recorder →
        </button>
      </div>

      <form onSubmit={(e) => void handleSave(e)}>
        <div className="card">
          <h3 style={{ marginTop: 0, marginBottom: 4 }}>1. Storage Bucket (S3-Compatible)</h3>
          <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
            Credentials stay strictly in your local browser storage. Videos upload directly from
            Chrome to your bucket via AWS SigV4.
          </p>

          <div className="tabs">
            {(['r2', 's3', 'b2', 'custom'] as StorageProvider[]).map((p) => (
              <button
                key={p}
                type="button"
                className={`tab ${provider === p ? 'active' : ''}`}
                onClick={() => switchProvider(p)}
              >
                {p === 'r2'
                  ? 'Cloudflare R2'
                  : p === 's3'
                    ? 'AWS S3'
                    : p === 'b2'
                      ? 'Backblaze B2'
                      : 'Custom S3'}
              </button>
            ))}
          </div>

          <div className="grid-2">
            <div className="field">
              <label>S3 Endpoint URL</label>
              <input
                className="input"
                required
                placeholder={PROVIDER_DEFAULTS[provider].endpointHint}
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Region</label>
              <input
                className="input"
                required
                placeholder="auto"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
              />
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label>Bucket Name</label>
              <input
                className="input"
                required
                placeholder="my-openreel-videos"
                value={bucket}
                onChange={(e) => setBucket(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Public Base URL (r2.dev or Custom Domain)</label>
              <input
                className="input"
                required
                placeholder="https://pub-xxxx.r2.dev"
                value={publicBaseUrl}
                onChange={(e) => setPublicBaseUrl(e.target.value)}
              />
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label>Access Key ID (Bucket-Scoped)</label>
              <input
                className="input"
                required
                placeholder="R2 / S3 Access Key ID"
                value={accessKeyId}
                onChange={(e) => setAccessKeyId(e.target.value)}
              />
            </div>
            <div className="field">
              <label>Secret Access Key</label>
              <input
                className="input"
                type="password"
                required
                placeholder="••••••••••••••••"
                value={secretAccessKey}
                onChange={(e) => setSecretAccessKey(e.target.value)}
              />
            </div>
          </div>

          <div className="field" style={{ maxWidth: 260 }}>
            <label>Folder Prefix (optional)</label>
            <input
              className="input"
              placeholder="openreel"
              value={keyPrefix}
              onChange={(e) => setKeyPrefix(e.target.value)}
            />
          </div>

          <div className="row" style={{ marginTop: 14 }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : savedToast ? 'Saved ✓' : 'Save Configuration'}
            </button>
            <button
              type="button"
              className="btn"
              disabled={testing || !endpoint || !bucket || !accessKeyId || !secretAccessKey}
              onClick={() => void handleTest()}
            >
              {testing ? 'Running Diagnostics…' : 'Test Connection (PUT / GET / Public / DELETE)'}
            </button>
          </div>

          {checkSteps.length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              {checkSteps.map((step) => (
                <div className="step-row" key={step.name}>
                  <span style={{ color: step.ok ? 'var(--success)' : 'var(--danger)' }}>
                    {step.ok ? '✓' : '✕'}
                  </span>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{step.name}</div>
                    <div className="muted">{step.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>2. Bucket CORS Policy (Required for Direct Upload & HLS)</h3>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                void navigator.clipboard.writeText(RECOMMENDED_CORS_JSON);
                setCorsCopied(true);
                setTimeout(() => setCorsCopied(false), 1500);
              }}
            >
              {corsCopied ? 'Copied ✓' : 'Copy CORS JSON'}
            </button>
          </div>
          <p className="muted" style={{ marginTop: 0 }}>
            In Cloudflare Dashboard → R2 → your bucket → Settings → CORS Policy, paste this JSON:
          </p>
          <div className="code-block">{RECOMMENDED_CORS_JSON}</div>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0, marginBottom: 6 }}>3. Hosted Watch Page (Short Links + Previews)</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            Registers a clean short URL (e.g. <code>/v/a9k2x1</code>) with OpenGraph Slack/Discord
            previews pointing directly to your R2 HLS manifest. Zero video bytes touch the watch server.
          </p>
          <div className="row" style={{ marginBottom: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={watchEnabled}
                onChange={(e) => setWatchEnabled(e.target.checked)}
              />
              Enable hosted short links &amp; watch page
            </label>
          </div>
          <div className="field">
            <label>Watch Worker Base URL</label>
            <input
              className="input"
              disabled={!watchEnabled}
              placeholder="https://watch.yourdomain.com"
              value={watchUrl}
              onChange={(e) => setWatchUrl(e.target.value)}
            />
          </div>
        </div>
      </form>
    </div>
  );
}
