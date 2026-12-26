export type StorageProvider = 'r2' | 's3' | 'b2' | 'custom';

export interface S3StorageConfig {
  provider: StorageProvider;
  /** S3-compatible endpoint URL, e.g. https://<account_id>.r2.cloudflarestorage.com */
  endpoint: string;
  /** Signing region, e.g. "auto" for Cloudflare R2 or "us-east-1" for AWS S3 */
  region: string;
  /** Bucket name */
  bucket: string;
  /** Access Key ID (scoped to this bucket) */
  accessKeyId: string;
  /** Secret Access Key */
  secretAccessKey: string;
  /** Public base URL where bucket objects are readable, e.g. https://pub-xxx.r2.dev or https://videos.yourdomain.com */
  publicBaseUrl: string;
  /** Optional key prefix inside the bucket (default: "openreel") */
  keyPrefix?: string;
}

export interface WatchServiceConfig {
  /** Base URL of the hosted Cloudflare Worker watch app, e.g. https://watch.openreel.dev or http://localhost:8787 */
  baseUrl: string;
  /** Whether to automatically register a short link on the hosted watch service */
  enabled: boolean;
}

export interface ExtensionSettings {
  storage: S3StorageConfig | null;
  watchService: WatchServiceConfig;
  defaultQuality: '1080p' | '720p';
  defaultFps: 30 | 60;
  webcamCorner: 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';
  webcamSizePct: number;
}

export interface VideoMeta {
  videoId: string;
  title: string;
  createdAt: string;
  durationSec: number;
  width: number;
  height: number;
  segmentCount: number;
  manifestUrl: string;
  thumbnailUrl: string;
  shortId?: string;
  shareUrl?: string;
  /** Stored only inside the user's R2 bucket so any browser with their R2 credentials can manage/delete the short link */
  manageSecret?: string;
}

export interface CreateShortLinkRequest {
  manifestUrl: string;
  thumbnailUrl?: string;
  title: string;
  durationSec: number;
  width?: number;
  height?: number;
}

export interface CreateShortLinkResponse {
  shortId: string;
  shareUrl: string;
  manageSecret: string;
}

export interface UpdateShortLinkRequest {
  title?: string;
}
