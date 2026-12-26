export interface HlsSegmentEntry {
  filename: string;
  durationSec: number;
}

export interface BuildPlaylistOptions {
  initSegmentFilename: string;
  segments: HlsSegmentEntry[];
  /** When true, marks playlist as complete VOD (#EXT-X-ENDLIST) */
  ended: boolean;
}

/**
 * Generates an HLS v7 CMAF (fMP4) playlist compatible with Safari native HLS and hls.js.
 */
export function buildHlsPlaylist(options: BuildPlaylistOptions): string {
  const maxDuration = options.segments.reduce(
    (max, seg) => Math.max(max, Math.ceil(seg.durationSec)),
    4
  );

  const lines: string[] = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    `#EXT-X-TARGETDURATION:${Math.max(1, maxDuration)}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    options.ended ? '#EXT-X-PLAYLIST-TYPE:VOD' : '#EXT-X-PLAYLIST-TYPE:EVENT',
    '#EXT-X-INDEPENDENT-SEGMENTS',
    `#EXT-X-MAP:URI="${options.initSegmentFilename}"`,
  ];

  for (const seg of options.segments) {
    lines.push(`#EXTINF:${seg.durationSec.toFixed(3)},`);
    lines.push(seg.filename);
  }

  if (options.ended) {
    lines.push('#EXT-X-ENDLIST');
  }

  return `${lines.join('\n')}\n`;
}

export function generateVideoId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz';
  let id = '';
  for (let i = 0; i < bytes.length; i++) {
    id += alphabet[bytes[i]! % alphabet.length];
  }
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${datePart}-${id}`;
}
