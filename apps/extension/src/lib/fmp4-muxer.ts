/**
 * Zero-dependency ISO BMFF / CMAF fragmented MP4 (fMP4) muxer for WebCodecs H.264 + AAC.
 * Produces an HLS v7 compatible `init.mp4` (ftyp + moov) and self-contained `.m4s` segments (moof + mdat).
 */

export interface VideoTrackInit {
  width: number;
  height: number;
  timescale: number;
  /** Raw avcC box payload from WebCodecs VideoEncoder decoderConfig.description */
  avcC: Uint8Array;
}

export interface AudioTrackInit {
  sampleRate: number;
  channelCount: number;
  /** Raw AudioSpecificConfig bytes from WebCodecs AudioEncoder decoderConfig.description */
  audioSpecificConfig: Uint8Array;
}

export interface MuxedSample {
  data: Uint8Array;
  duration: number;
  isKeyFrame: boolean;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function fourCC(type: string): Uint8Array {
  return new Uint8Array([
    type.charCodeAt(0),
    type.charCodeAt(1),
    type.charCodeAt(2),
    type.charCodeAt(3),
  ]);
}

function u16(v: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v);
  return b;
}

function u32(v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v >>> 0);
  return b;
}

function i32(v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setInt32(0, v | 0);
  return b;
}

function u64(v: number): Uint8Array {
  const b = new Uint8Array(8);
  const view = new DataView(b.buffer);
  const hi = Math.floor(v / 0x100000000);
  const lo = v >>> 0;
  view.setUint32(0, hi >>> 0);
  view.setUint32(4, lo);
  return b;
}

function box(type: string, ...payloads: Uint8Array[]): Uint8Array {
  const body = concatBytes(payloads);
  const out = new Uint8Array(8 + body.byteLength);
  new DataView(out.buffer).setUint32(0, out.byteLength);
  out.set(fourCC(type), 4);
  out.set(body, 8);
  return out;
}

function fullBox(type: string, version: number, flags: number, ...payloads: Uint8Array[]): Uint8Array {
  const header = new Uint8Array(4);
  header[0] = version & 0xff;
  header[1] = (flags >>> 16) & 0xff;
  header[2] = (flags >>> 8) & 0xff;
  header[3] = flags & 0xff;
  return box(type, header, ...payloads);
}

const IDENTITY_MATRIX = new Uint8Array([
  0x00, 0x01, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0x00, 0x01, 0x00, 0x00, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0x40, 0x00, 0x00, 0x00,
]);

function createMvhd(timescale: number, nextTrackId: number): Uint8Array {
  return fullBox(
    'mvhd',
    0,
    0,
    u32(0), // creation_time
    u32(0), // modification_time
    u32(timescale),
    u32(0), // duration (0 for fragmented)
    u32(0x00010000), // rate 1.0
    u16(0x0100), // volume 1.0
    new Uint8Array(10), // reserved
    IDENTITY_MATRIX,
    new Uint8Array(24), // pre_defined
    u32(nextTrackId)
  );
}

function createTkhd(trackId: number, width: number, height: number, isAudio: boolean): Uint8Array {
  return fullBox(
    'tkhd',
    0,
    0x000003, // track_enabled | track_in_movie
    u32(0),
    u32(0),
    u32(trackId),
    u32(0),
    u32(0), // duration
    new Uint8Array(8),
    u16(0),
    u16(isAudio ? 1 : 0),
    u16(isAudio ? 0x0100 : 0),
    u16(0),
    IDENTITY_MATRIX,
    u32(width << 16),
    u32(height << 16)
  );
}

function createMdhd(timescale: number): Uint8Array {
  return fullBox(
    'mdhd',
    0,
    0,
    u32(0),
    u32(0),
    u32(timescale),
    u32(0),
    u16(0x55c4), // 'und'
    u16(0)
  );
}

function createHdlr(handlerType: 'vide' | 'soun', name: string): Uint8Array {
  const nameBytes = new TextEncoder().encode(`${name}\0`);
  return fullBox(
    'hdlr',
    0,
    0,
    u32(0),
    fourCC(handlerType),
    new Uint8Array(12),
    nameBytes
  );
}

function createDinf(): Uint8Array {
  const url = fullBox('url ', 0, 1);
  const dref = fullBox('dref', 0, 0, u32(1), url);
  return box('dinf', dref);
}

function createEmptySampleTables(stsdEntry: Uint8Array): Uint8Array {
  const stsd = fullBox('stsd', 0, 0, u32(1), stsdEntry);
  const stts = fullBox('stts', 0, 0, u32(0));
  const stsc = fullBox('stsc', 0, 0, u32(0));
  const stsz = fullBox('stsz', 0, 0, u32(0), u32(0));
  const stco = fullBox('stco', 0, 0, u32(0));
  return box('stbl', stsd, stts, stsc, stsz, stco);
}

function createVideoTrak(trackId: number, video: VideoTrackInit): Uint8Array {
  const avcCBox = box('avcC', video.avcC);
  const avc1 = box(
    'avc1',
    new Uint8Array(6), // reserved
    u16(1), // data_reference_index
    new Uint8Array(16), // pre_defined + reserved
    u16(video.width),
    u16(video.height),
    u32(0x00480000), // horizresolution 72 dpi
    u32(0x00480000), // vertresolution 72 dpi
    u32(0),
    u16(1), // frame_count
    new Uint8Array(32), // compressorname
    u16(0x0018), // depth
    u16(0xffff), // pre_defined = -1
    avcCBox
  );

  const vmhd = fullBox('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0));
  const minf = box('minf', vmhd, createDinf(), createEmptySampleTables(avc1));
  const mdia = box('mdia', createMdhd(video.timescale), createHdlr('vide', 'OpenReel Video'), minf);
  return box('trak', createTkhd(trackId, video.width, video.height, false), mdia);
}

function descriptor(tag: number, payload: Uint8Array): Uint8Array {
  const len = payload.byteLength;
  const out = new Uint8Array(2 + len);
  out[0] = tag;
  out[1] = len;
  out.set(payload, 2);
  return out;
}

function createEsds(audioSpecificConfig: Uint8Array): Uint8Array {
  const decSpecificInfo = descriptor(0x05, audioSpecificConfig);
  const decConfigPayload = concatBytes([
    new Uint8Array([
      0x40, // objectTypeIndication: Audio ISO/IEC 14496-3 (AAC)
      0x15, // streamType: AudioStream (5 << 2 | 1)
      0x00, 0x00, 0x00, // bufferSizeDB
      0x00, 0x01, 0xf4, 0x00, // maxBitrate (~128kbps)
      0x00, 0x01, 0xf4, 0x00, // avgBitrate (~128kbps)
    ]),
    decSpecificInfo,
  ]);
  const decConfig = descriptor(0x04, decConfigPayload);
  const slConfig = descriptor(0x06, new Uint8Array([0x02]));
  const esDescPayload = concatBytes([
    new Uint8Array([0x00, 0x02, 0x00]), // ES_ID=2, flags=0
    decConfig,
    slConfig,
  ]);
  const esDesc = descriptor(0x03, esDescPayload);
  return fullBox('esds', 0, 0, esDesc);
}

function createAudioTrak(trackId: number, audio: AudioTrackInit): Uint8Array {
  const mp4a = box(
    'mp4a',
    new Uint8Array(6), // reserved
    u16(1), // data_reference_index
    new Uint8Array(8), // reserved
    u16(audio.channelCount),
    u16(16), // sampleSize
    u16(0),
    u16(0),
    u32(audio.sampleRate << 16),
    createEsds(audio.audioSpecificConfig)
  );

  const smhd = fullBox('smhd', 0, 0, u16(0), u16(0));
  const minf = box('minf', smhd, createDinf(), createEmptySampleTables(mp4a));
  const mdia = box('mdia', createMdhd(audio.sampleRate), createHdlr('soun', 'OpenReel Audio'), minf);
  return box('trak', createTkhd(trackId, 0, 0, true), mdia);
}

function createTrex(trackId: number): Uint8Array {
  return fullBox(
    'trex',
    0,
    0,
    u32(trackId),
    u32(1), // default_sample_description_index
    u32(0),
    u32(0),
    u32(0)
  );
}

export function createInitSegment(video: VideoTrackInit, audio?: AudioTrackInit): Uint8Array {
  const ftyp = box(
    'ftyp',
    fourCC('iso5'),
    u32(0x00000200),
    fourCC('iso5'),
    fourCC('iso6'),
    fourCC('mp41'),
    fourCC('cmfc')
  );

  const traks: Uint8Array[] = [createVideoTrak(1, video)];
  const trexes: Uint8Array[] = [createTrex(1)];

  if (audio) {
    traks.push(createAudioTrak(2, audio));
    trexes.push(createTrex(2));
  }

  const mvex = box('mvex', ...trexes);
  const moov = box('moov', createMvhd(video.timescale, audio ? 3 : 2), ...traks, mvex);
  return concatBytes([ftyp, moov]);
}

function createTraf(
  trackId: number,
  baseMediaDecodeTime: number,
  samples: MuxedSample[],
  dataOffset: number,
  isAudio: boolean
): Uint8Array {
  // tfhd flag 0x020000 = default-base-is-moof
  const tfhd = fullBox('tfhd', 0, 0x020000, u32(trackId));
  const tfdt = fullBox('tfdt', 1, 0, u64(baseMediaDecodeTime));

  // trun flags: 0x000001 (data_offset) | 0x000100 (duration) | 0x000200 (size) | 0x000400 (flags)
  const sampleEntries: Uint8Array[] = [];
  for (const s of samples) {
    const sampleFlags = isAudio
      ? 0x02000000
      : s.isKeyFrame
        ? 0x02000000
        : 0x01010000;
    sampleEntries.push(u32(s.duration), u32(s.data.byteLength), u32(sampleFlags));
  }

  const trun = fullBox(
    'trun',
    0,
    0x000701,
    u32(samples.length),
    i32(dataOffset),
    ...sampleEntries
  );

  return box('traf', tfhd, tfdt, trun);
}

export function createMediaSegment(options: {
  sequenceNumber: number;
  videoBaseDecodeTime: number;
  videoSamples: MuxedSample[];
  audioBaseDecodeTime?: number;
  audioSamples?: MuxedSample[];
}): Uint8Array {
  const { sequenceNumber, videoBaseDecodeTime, videoSamples, audioBaseDecodeTime = 0, audioSamples } = options;
  const hasAudio = Boolean(audioSamples && audioSamples.length > 0);

  const mfhd = fullBox('mfhd', 0, 0, u32(sequenceNumber));

  // Pass 1: measure moof size with placeholder data_offset = 0
  const videoTrafMeasure = createTraf(1, videoBaseDecodeTime, videoSamples, 0, false);
  const audioTrafMeasure = hasAudio
    ? createTraf(2, audioBaseDecodeTime, audioSamples!, 0, true)
    : null;
  const moofMeasure = audioTrafMeasure
    ? box('moof', mfhd, videoTrafMeasure, audioTrafMeasure)
    : box('moof', mfhd, videoTrafMeasure);

  const videoPayload = concatBytes(videoSamples.map((s) => s.data));
  const audioPayload = hasAudio ? concatBytes(audioSamples!.map((s) => s.data)) : new Uint8Array(0);

  // Pass 2: build moof with exact data_offset pointing inside mdat (8 bytes after moof)
  const videoDataOffset = moofMeasure.byteLength + 8;
  const audioDataOffset = videoDataOffset + videoPayload.byteLength;

  const videoTraf = createTraf(1, videoBaseDecodeTime, videoSamples, videoDataOffset, false);
  const audioTraf = hasAudio
    ? createTraf(2, audioBaseDecodeTime, audioSamples!, audioDataOffset, true)
    : null;

  const moof = audioTraf
    ? box('moof', mfhd, videoTraf, audioTraf)
    : box('moof', mfhd, videoTraf);

  const mdat = hasAudio ? box('mdat', videoPayload, audioPayload) : box('mdat', videoPayload);
  return concatBytes([moof, mdat]);
}

/**
 * Fallback 2-byte AudioSpecificConfig generator for AAC-LC if WebCodecs does not emit description bytes.
 */
export function buildAacLcAudioSpecificConfig(sampleRate: number, channelCount: number): Uint8Array {
  const sampleRates = [
    96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
  ];
  const freqIndex = Math.max(0, sampleRates.indexOf(sampleRate));
  const audioObjectType = 2; // AAC-LC
  const byte0 = ((audioObjectType << 3) | (freqIndex >>> 1)) & 0xff;
  const byte1 = (((freqIndex & 1) << 7) | ((channelCount & 0x0f) << 3)) & 0xff;
  return new Uint8Array([byte0, byte1]);
}
