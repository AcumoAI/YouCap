import React, { useEffect, useMemo, useState } from 'react';
import type { ExtensionSettings, S3StorageConfig, StorageProvider, VideoMeta } from '@youcap/shared';
import {
  DEFAULT_SETTINGS,
  DEFAULT_WATCH_BASE_URL,
  deleteVideo,
  getCachedLibrary,
  listBucketVideos,
  loadSettings,
  renameVideo,
  saveSettings,
  testStorageConnection,
  type ConnectionCheckStep,
} from '../lib/storage';

type SettingsSection = 'library' | 'storage' | 'cors' | 'watch' | 'defaults';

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

function getInitialSection(): SettingsSection {
  const hash = window.location.hash.replace('#', '');
  if (hash === 'library' || hash === 'storage' || hash === 'cors' || hash === 'watch' || hash === 'defaults') {
    return hash;
  }
  return 'storage';
}

export function Options() {
  const [section, setSection] = useState<SettingsSection>(getInitialSection);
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
  const [smartPasteHint, setSmartPasteHint] = useState<string | null>(null);
  const [showR2Guide, setShowR2Guide] = useState(false);

  const [watchUrl, setWatchUrl] = useState(DEFAULT_WATCH_BASE_URL);
  const [watchEnabled, setWatchEnabled] = useState(true);

  const [defaultQuality, setDefaultQuality] = useState<'1080p' | '720p'>('1080p');
  const [defaultFps, setDefaultFps] = useState<30 | 60>(30);

  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [testing, setTesting] = useState(false);
  const [checkSteps, setCheckSteps] = useState<ConnectionCheckStep[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Full Library State
  const [videos, setVideos] = useState<VideoMeta[]>([]);
  const [libLoading, setLibLoading] = useState(false);
  const [libError, setLibError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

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
      } else {
        setShowR2Guide(true);
      }
      setWatchUrl(s.watchService.baseUrl);
      setWatchEnabled(s.watchService.enabled);
      setDefaultQuality(s.defaultQuality);
      setDefaultFps(s.defaultFps);
    });

    void getCachedLibrary().then((cached) => {
      if (cached.length > 0) setVideos(cached);
    });
  }, []);

  // Load fresh bucket library when entering the Library section
  useEffect(() => {
    if (section !== 'library' || !settings.storage) return;
    void refreshLibrary(false);
  }, [section, settings.storage]);

  const refreshLibrary = async (forceRebuild: boolean) => {
    if (!settings.storage) return;
    setLibLoading(true);
    setLibError(null);
    try {
      const list = await listBucketVideos(settings.storage, { forceRebuild });
      setVideos(list);
    } catch (err) {
      setLibError(err instanceof Error ? err.message : 'Failed to sync bucket library');
    } finally {
      setLibLoading(false);
    }
  };

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.videoId.toLowerCase().includes(q) ||
        (v.shortId?.toLowerCase().includes(q) ?? false)
    );
  }, [videos, searchQuery]);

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

  /**
   * Smart Paste: If the user pastes Cloudflare's full S3 API URL including "/<bucket-name>",
   * automatically split out the base endpoint and pre-fill Bucket Name.
   */
  const handleEndpointChange = (raw: string) => {
    const trimmed = raw.trim();
    try {
      const parsed = new URL(trimmed);
      const pathParts = parsed.pathname.split('/').filter(Boolean);
      if (pathParts.length === 1 && /r2\.cloudflarestorage\.com$/i.test(parsed.hostname)) {
        const extractedBucket = decodeURIComponent(pathParts[0]!);
        setEndpoint(parsed.origin);
        if (!bucket.trim()) {
          setBucket(extractedBucket);
        }
        setSmartPasteHint(`Auto-split bucket "${extractedBucket}" from Cloudflare S3 API URL`);
        return;
      }
    } catch {
      // Partial input while typing
    }
    setSmartPasteHint(null);
    setEndpoint(raw);
  };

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

  const handleRenameSubmit = async (video: VideoMeta) => {
    if (!settings.storage || !editingTitle.trim()) return;
    try {
      const updated = await renameVideo(settings.storage, settings.watchService, video, editingTitle);
      setVideos((prev) => prev.map((v) => (v.videoId === video.videoId ? updated : v)));
      setEditingId(null);
    } catch (err) {
      setLibError(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleDeleteVideo = async (video: VideoMeta) => {
    if (!settings.storage) return;
    const confirmed = window.confirm(
      `Permanently delete "${video.title}" from your R2 bucket and remove its short link?`
    );
    if (!confirmed) return;
    setDeletingId(video.videoId);
    try {
      const next = await deleteVideo(settings.storage, settings.watchService, video);
      setVideos(next);
    } catch (err) {
      setLibError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeletingId(null);
    }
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

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const sectionLabel: Record<SettingsSection, string> = {
    library: 'Video Library',
    storage: 'Storage',
    cors: 'CORS & Diagnostics',
    watch: 'Watch Service',
    defaults: 'Capture Defaults',
  };

  return (
    <div className="app-shell">
      {/* Navigation Sidebar */}
      <nav className="nav-sidebar">
        <div className="sidebar-header">
          <div className="row" style={{ gap: 8 }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" style={{ color: 'var(--accent)' }}>
              <circle cx="12" cy="12" r="5" fill="currentColor" />
              <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2" strokeOpacity="0.6" />
            </svg>
            <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
              <span style={{ fontWeight: 600, fontSize: 13.5 }}>YouCap</span>
              <span style={{ fontSize: 10.5, color: 'var(--text-muted)', fontWeight: 500 }}>
                by Acumo AI
              </span>
            </div>
          </div>
        </div>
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
              className={`nav-item ${section === 'library' ? 'active' : ''}`}
              onClick={() => setSection('library')}
            >
              <span>Video Library</span>
              {videos.length > 0 && <span className="tag mono">{videos.length}</span>}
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
              {settings.storage && <span className="tag tag-accent">{settings.storage.provider.toUpperCase()}</span>}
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

        <div style={{ padding: '10px 14px', borderTop: '1px solid var(--border)', fontSize: 11.5, color: 'var(--text-muted)' }}>
          <a
            href="https://acumoai.com"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--text-secondary)', textDecoration: 'none', display: 'flex', justifyContent: 'space-between' }}
          >
            <span>Acumo AI</span>
            <span>↗</span>
          </a>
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
            {/* ==================== VIDEO LIBRARY ==================== */}
            {section === 'library' && (
              <div className="section-block">
                <div className="section-header-row">
                  <div>
                    <h1 className="section-heading">Video Library</h1>
                    <p className="section-desc">
                      Synced directly from <span className="mono">_index.json</span> inside your bucket. Rename or delete syncs both R2 and short links.
                    </p>
                  </div>
                  <div className="row">
                    <button
                      className="btn btn-sm"
                      disabled={libLoading || !settings.storage}
                      onClick={() => void refreshLibrary(false)}
                    >
                      {libLoading ? 'Syncing…' : 'Sync'}
                    </button>
                    <button
                      className="btn btn-sm"
                      title="Rescan all meta.json files in bucket and rebuild _index.json"
                      disabled={libLoading || !settings.storage}
                      onClick={() => void refreshLibrary(true)}
                    >
                      Rebuild Index
                    </button>
                  </div>
                </div>

                {!settings.storage ? (
                  <div className="panel">
                    <div className="panel-body">
                      <div className="callout">
                        <div>
                          <div className="callout-title">Connect a bucket to view your library</div>
                          <div className="callout-sub">Set up Cloudflare R2 or S3 under Configuration → Storage.</div>
                        </div>
                        <button className="btn btn-primary" onClick={() => setSection('storage')}>
                          Go to Storage
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div style={{ marginBottom: 14 }}>
                      <input
                        className="input"
                        placeholder="Search clips by title or ID…"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                    </div>

                    {libError && (
                      <div className="callout callout-danger" style={{ marginBottom: 14 }}>
                        <div className="callout-sub" style={{ color: '#fca5a5' }}>{libError}</div>
                      </div>
                    )}

                    <div className="panel">
                      {filteredVideos.length === 0 ? (
                        <div className="panel-body" style={{ textAlign: 'center', padding: 36 }}>
                          <div style={{ fontWeight: 500, marginBottom: 4 }}>
                            {libLoading ? 'Loading clips from bucket…' : 'No recordings found'}
                          </div>
                          <div className="muted">
                            {searchQuery
                              ? 'Try a different search query.'
                              : 'Record a clip in Studio and it will appear here immediately.'}
                          </div>
                        </div>
                      ) : (
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th style={{ width: 84 }}>Preview</th>
                              <th>Title</th>
                              <th style={{ width: 78 }}>Length</th>
                              <th style={{ width: 110 }}>Created</th>
                              <th style={{ width: 220, textAlign: 'right' }}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredVideos.map((v) => {
                              const isEditing = editingId === v.videoId;
                              return (
                                <tr key={v.videoId}>
                                  <td>
                                    <div className="clip-thumb">
                                      {v.thumbnailUrl && <img src={v.thumbnailUrl} alt="" loading="lazy" />}
                                    </div>
                                  </td>
                                  <td className="primary">
                                    {isEditing ? (
                                      <div className="input-group">
                                        <input
                                          className="input"
                                          style={{ height: 28 }}
                                          autoFocus
                                          value={editingTitle}
                                          onChange={(e) => setEditingTitle(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') void handleRenameSubmit(v);
                                            if (e.key === 'Escape') setEditingId(null);
                                          }}
                                        />
                                        <button
                                          className="btn btn-primary btn-sm"
                                          onClick={() => void handleRenameSubmit(v)}
                                        >
                                          Save
                                        </button>
                                        <button
                                          className="btn btn-sm"
                                          onClick={() => setEditingId(null)}
                                        >
                                          Cancel
                                        </button>
                                      </div>
                                    ) : (
                                      <div>
                                        <div>{v.title}</div>
                                        <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                          {v.shortId ? `/v/${v.shortId}` : v.videoId}
                                        </div>
                                      </div>
                                    )}
                                  </td>
                                  <td className="mono">{formatDuration(v.durationSec)}</td>
                                  <td>{new Date(v.createdAt).toLocaleDateString()}</td>
                                  <td>
                                    <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                                      <button
                                        className={`btn btn-sm ${copiedKey === v.videoId ? 'btn-primary' : ''}`}
                                        onClick={() => copyText(v.videoId, v.shareUrl ?? v.manifestUrl)}
                                      >
                                        {copiedKey === v.videoId ? 'Copied' : 'Copy'}
                                      </button>
                                      <button
                                        className="btn btn-sm"
                                        onClick={() =>
                                          void chrome.tabs.create({ url: v.shareUrl ?? v.manifestUrl })
                                        }
                                      >
                                        Open ↗
                                      </button>
                                      <button
                                        className="btn btn-sm"
                                        onClick={() => {
                                          setEditingId(v.videoId);
                                          setEditingTitle(v.title);
                                        }}
                                      >
                                        Rename
                                      </button>
                                      <button
                                        className="btn btn-sm btn-danger"
                                        disabled={deletingId === v.videoId}
                                        onClick={() => void handleDeleteVideo(v)}
                                      >
                                        {deletingId === v.videoId ? '…' : 'Delete'}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ==================== STORAGE SETUP ==================== */}
            {section === 'storage' && (
              <form onSubmit={(e) => void handleSave(e)}>
                {/* Collapsible 60-Second R2 Quick Guide */}
                <div className="panel" style={{ marginBottom: 24 }}>
                  <div className="panel-body" style={{ padding: '14px 20px' }}>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <div>
                        <div className="callout-title">60-Second Cloudflare R2 Setup Checklist</div>
                        <div className="callout-sub">
                          10 GB/month free with zero egress fees — paste your full S3 API URL below to auto-fill Endpoint &amp; Bucket.
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setShowR2Guide((v) => !v)}
                      >
                        {showR2Guide ? 'Hide Guide' : 'Show Guide'}
                      </button>
                    </div>
                    {showR2Guide && (
                      <ol className="guide-steps">
                        <li>
                          In Cloudflare Dashboard → <strong>R2 Object Storage</strong>, create a bucket (e.g. <span className="mono">youcap-videos</span>).
                        </li>
                        <li>
                          Open the bucket → <strong>Settings</strong> → copy <strong>S3 API</strong> into <strong>Endpoint</strong> below (we auto-strip the bucket suffix).
                        </li>
                        <li>
                          In the same Settings tab, enable <strong>Public Development URL</strong> (or attach a Custom Domain) and paste it into <strong>Public Base URL</strong>.
                        </li>
                        <li>
                          Still in Settings → <strong>CORS Policy</strong>, paste the JSON from the CORS callout below and save.
                        </li>
                        <li>
                          Go to <strong>R2 Overview → Manage R2 API Tokens → Create API Token</strong> with <strong>Object Read &amp; Write</strong> scoped to your bucket, then copy the <strong>S3 Access Key ID</strong> &amp; <strong>Secret Access Key</strong>.
                        </li>
                      </ol>
                    )}
                  </div>
                </div>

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
                          <span className="form-label-sub">Paste Cloudflare S3 API URL directly</span>
                        </div>
                        <div className="form-control">
                          <div className="input-group">
                            <input
                              className="input input-mono"
                              required
                              placeholder={activeProvider.endpointHint}
                              value={endpoint}
                              onChange={(e) => handleEndpointChange(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn"
                              onClick={() => copyText('endpoint', endpoint)}
                            >
                              {copiedKey === 'endpoint' ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                          {smartPasteHint && (
                            <div className="field-help" style={{ color: 'var(--accent)' }}>
                              ✓ {smartPasteHint}
                            </div>
                          )}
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

                {/* Section 2: S3 Access Keys + Inline CORS Callout */}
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

                      <div className="callout" style={{ marginTop: 18 }}>
                        <div>
                          <div className="callout-title">Don&apos;t forget your bucket CORS policy</div>
                          <div className="callout-sub">
                            Required so viewers can play HLS streams directly from your R2 bucket.
                          </div>
                        </div>
                        <div className="row">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => copyText('cors-inline', RECOMMENDED_CORS_JSON)}
                          >
                            {copiedKey === 'cors-inline' ? 'Copied JSON ✓' : 'Copy CORS JSON'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            onClick={() => setSection('cors')}
                          >
                            View Policy
                          </button>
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
                                    <td style={{ fontSize: 12, wordBreak: 'break-word' }}>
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

            {/* ==================== CORS & DIAGNOSTICS ==================== */}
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
                            <td style={{ fontSize: 12 }}>{step.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ==================== WATCH SERVICE ==================== */}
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

            {/* ==================== CAPTURE DEFAULTS ==================== */}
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
