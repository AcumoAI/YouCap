import React, { useEffect, useState } from 'react';
import type { ExtensionSettings, VideoMeta } from '@youcap/shared';
import { getCachedLibrary, listBucketVideos, loadSettings } from '../lib/storage';

export function Popup() {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [videos, setVideos] = useState<VideoMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      // 1. Hydrate instantly from local browser cache (0ms load)
      const [s, cached] = await Promise.all([loadSettings(), getCachedLibrary()]);
      setSettings(s);
      if (cached.length > 0) {
        setVideos(cached);
        setLoading(false);
      }

      // 2. Revalidate from R2 _index.json in background
      if (s.storage) {
        try {
          const list = await listBucketVideos(s.storage);
          setVideos(list);
        } catch (err) {
          if (cached.length === 0) {
            setError(err instanceof Error ? err.message : 'Failed to load bucket library');
          }
        }
      }
      setLoading(false);
    })();
  }, []);

  const openRecorder = () => {
    void chrome.runtime.sendMessage({ type: 'OPEN_RECORDER' });
    window.close();
  };

  const openOptions = () => {
    void chrome.runtime.openOptionsPage();
  };

  const openLibrary = () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL('options.html#library') });
    window.close();
  };

  const copyLink = async (video: VideoMeta) => {
    const url = video.shareUrl ?? video.manifestUrl;
    await navigator.clipboard.writeText(url);
    setCopiedId(video.videoId);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const formatRelative = (iso: string) => {
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(iso).toLocaleDateString();
  };

  return (
    <div>
      <div className="popup-header">
        <div className="row" style={{ gap: 8 }}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" style={{ color: 'var(--accent)' }}>
            <circle cx="12" cy="12" r="5" fill="currentColor" />
            <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="2" strokeOpacity="0.6" />
          </svg>
          <span style={{ fontWeight: 600, fontSize: 13.5 }}>YouCap</span>
          <span className="tag">BYOS</span>
        </div>
        <button className="btn btn-sm" onClick={openOptions}>
          Settings
        </button>
      </div>

      <div className="popup-content">
        {!settings?.storage ? (
          <div className="panel">
            <div className="panel-body" style={{ padding: 16 }}>
              <div className="callout-title" style={{ marginBottom: 4 }}>
                No storage bucket connected
              </div>
              <div className="callout-sub" style={{ marginBottom: 14 }}>
                Connect Cloudflare R2 or any S3-compatible bucket to start streaming live HLS clips.
              </div>
              <button className="btn btn-primary btn-full" onClick={openOptions}>
                Configure Storage
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="panel">
              <div className="panel-body" style={{ padding: 14 }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
                  <span className="tag tag-accent">
                    <span className="dot" />
                    {settings.storage.provider.toUpperCase()} Connected
                  </span>
                  <span className="muted mono" style={{ fontSize: 11 }}>
                    {settings.storage.bucket}
                  </span>
                </div>
                <button className="btn btn-primary btn-lg btn-full" onClick={openRecorder}>
                  New Recording
                </button>
              </div>
            </div>

            <div>
              <div
                className="row"
                style={{ justifyContent: 'space-between', padding: '0 2px 6px' }}
              >
                <span className="nav-group-label" style={{ padding: 0 }}>
                  Recent Captures ({videos.length})
                </span>
                <button
                  className="btn btn-sm btn-ghost"
                  style={{ height: 22, padding: '0 6px', fontSize: 11.5 }}
                  onClick={openLibrary}
                >
                  Manage Library →
                </button>
              </div>

              <div className="panel">
                {loading ? (
                  <div style={{ padding: 18, textAlign: 'center' }} className="muted">
                    Syncing from {settings.storage.bucket}…
                  </div>
                ) : error ? (
                  <div style={{ padding: 14, color: '#fca5a5', fontSize: 12 }}>{error}</div>
                ) : videos.length === 0 ? (
                  <div style={{ padding: 20, textAlign: 'center' }}>
                    <div style={{ fontSize: 12.5, fontWeight: 500, marginBottom: 2 }}>
                      No recordings yet
                    </div>
                    <div className="muted" style={{ fontSize: 11.5 }}>
                      Clips saved to your bucket appear here automatically.
                    </div>
                  </div>
                ) : (
                  <div>
                    {videos.slice(0, 5).map((v) => (
                      <div className="clip-row" key={v.videoId}>
                        <div className="clip-thumb">
                          {v.thumbnailUrl && <img src={v.thumbnailUrl} alt="" loading="lazy" />}
                          <span className="clip-dur">{formatDuration(v.durationSec)}</span>
                        </div>
                        <div className="clip-info">
                          <div className="clip-title" title={v.title}>
                            {v.title}
                          </div>
                          <div className="clip-meta">{formatRelative(v.createdAt)}</div>
                        </div>
                        <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                          <button
                            className={`btn btn-sm ${copiedId === v.videoId ? 'btn-primary' : ''}`}
                            onClick={() => void copyLink(v)}
                          >
                            {copiedId === v.videoId ? 'Copied' : 'Copy'}
                          </button>
                          <button
                            className="btn btn-sm"
                            title="Open Watch Page"
                            onClick={() =>
                              void chrome.tabs.create({ url: v.shareUrl ?? v.manifestUrl })
                            }
                          >
                            ↗
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      <div
        style={{
          padding: '8px 14px',
          borderTop: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11,
          color: 'var(--text-muted)',
        }}
      >
        <span>
          Built by{' '}
          <a
            href="https://acumoai.com"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--text-secondary)', textDecoration: 'none', fontWeight: 500 }}
          >
            Acumo AI
          </a>
        </span>
        <a
          href="https://github.com/AcumoAI/YouCap"
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: 'var(--text-muted)', textDecoration: 'none' }}
        >
          Open Source ↗
        </a>
      </div>
    </div>
  );
}
