import React, { useEffect, useState } from 'react';
import type { ExtensionSettings, VideoMeta } from '@openreel/shared';
import { listBucketVideos, loadSettings } from '../lib/storage';

export function Popup() {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [videos, setVideos] = useState<VideoMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const s = await loadSettings();
      setSettings(s);
      if (s.storage) {
        try {
          const list = await listBucketVideos(s.storage);
          setVideos(list);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to load bucket library');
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

  return (
    <div className="popup-wrap">
      <div className="header">
        <div className="brand">
          <span className="brand-dot" />
          OpenReel
        </div>
        <button className="btn btn-sm" onClick={openOptions}>
          Storage Setup
        </button>
      </div>

      {!settings?.storage ? (
        <div className="card">
          <p style={{ marginTop: 0, fontWeight: 600 }}>Connect your R2 or S3 bucket</p>
          <p className="muted" style={{ marginBottom: 12 }}>
            Zero vendor lock-in. Recordings stream directly to your own Cloudflare R2 / S3 bucket
            with instant HLS links.
          </p>
          <button className="btn btn-primary btn-full" onClick={openOptions}>
            Open 60-Second R2 Setup Wizard
          </button>
        </div>
      ) : (
        <>
          <div className="card" style={{ padding: 12 }}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <span className="badge ok">● {settings.storage.provider.toUpperCase()} Connected</span>
              <span className="muted">{settings.storage.bucket}</span>
            </div>
            <button className="btn btn-primary btn-full" onClick={openRecorder}>
              ● New Live Recording
            </button>
          </div>

          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 12, color: 'var(--muted)' }}>
              BUCKET LIBRARY ({videos.length})
            </span>
          </div>

          {loading ? (
            <p className="muted">Syncing library from {settings.storage.bucket}…</p>
          ) : error ? (
            <div className="card" style={{ borderColor: 'rgba(239,68,68,0.4)' }}>
              <div style={{ color: '#fca5a5', fontSize: 12 }}>{error}</div>
            </div>
          ) : videos.length === 0 ? (
            <p className="muted">No recordings yet. Hit “New Live Recording” above to start.</p>
          ) : (
            <div className="video-list">
              {videos.slice(0, 6).map((v) => (
                <div className="video-item" key={v.videoId}>
                  <div className="video-meta">
                    <div className="video-title" title={v.title}>
                      {v.title}
                    </div>
                    <div className="video-sub">
                      {formatDuration(v.durationSec)} · {new Date(v.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 4 }}>
                    <button className="btn btn-sm" onClick={() => void copyLink(v)}>
                      {copiedId === v.videoId ? 'Copied!' : 'Copy'}
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={() => void chrome.tabs.create({ url: v.shareUrl ?? v.manifestUrl })}
                    >
                      Open
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
