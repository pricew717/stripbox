import exifr from 'exifr';
import { buildOutputFilename, formatGpsCoordinates } from './format';
import {
  detectWebpEncodeSupport,
  loadImageFromFile,
  reencodeImage,
  resolveActualMimeAndExt,
} from './canvas';

export type RiskCategory = 'gps' | 'device' | 'software' | 'timestamp' | 'lens';

export interface RawMetadataTag {
  key: string;
  segment: string;
  value: string;
  isHighRisk: boolean;
  riskCategory?: RiskCategory;
}

export interface RiskSummary {
  gps: { detected: boolean; latitude?: number; longitude?: number; altitude?: number; display?: string };
  device: { detected: boolean; details: string[] };
  software: { detected: boolean; details: string[] };
  timestamp: { detected: boolean; details: string[] };
  lens: { detected: boolean; details: string[] };
}

export interface MetadataReport {
  totalTags: number;
  privacyTagCount: number;
  iccTagCount: number;
  highRiskCount: number;
  risks: RiskSummary;
  tags: RawMetadataTag[];
}

export interface ScrubResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  originalSize: number;
  scrubbedSize: number;
  removedCount: number;
  gpsWiped: boolean;
  remainingTags: number;
  verifiedReport: MetadataReport;
}

const STRUCTURAL_CONTAINER_SEGMENTS = new Set(['JFIF']);
const STRUCTURAL_PNG_KEYS = new Set([
  'ImageWidth',
  'ImageHeight',
  'BitDepth',
  'ColorType',
  'Compression',
  'Filter',
  'Interlace',
]);

const DEVICE_KEYS = new Set([
  'Make',
  'Model',
  'HostComputer',
  'OwnerName',
  'CameraOwnerName',
  'BodySerialNumber',
  'SerialNumber',
  'InternalSerialNumber',
  'UniqueCameraModel',
]);

const SOFTWARE_KEYS = new Set([
  'Software',
  'CreatorTool',
  'ProcessingSoftware',
  'Artist',
  'Author',
  'Copyright',
  'ImageDescription',
  'Description',
  'UserComment',
  'Comment',
  'Disclaimer',
  'Source',
]);

const TIMESTAMP_KEYS = new Set([
  'DateTimeOriginal',
  'CreateDate',
  'Creation Time',
  'ModifyDate',
  'PNGModifyTime',
  'DateTime',
  'DateTimeDigitized',
  'GPSDateStamp',
  'GPSTimeStamp',
  'OffsetTimeOriginal',
]);

const LENS_KEYS = new Set([
  'LensModel',
  'LensMake',
  'LensInfo',
  'LensSerialNumber',
  'FocalLength',
  'FocalLengthIn35mmFormat',
  'FNumber',
  'ExposureTime',
  'ISO',
]);

const GPS_KEYS = new Set([
  'latitude',
  'longitude',
  'GPSLatitude',
  'GPSLatitudeRef',
  'GPSLongitude',
  'GPSLongitudeRef',
  'GPSAltitude',
  'GPSAltitudeRef',
  'GPSSpeed',
  'GPSTrack',
]);

function classifyRisk(key: string): RiskCategory | undefined {
  if (GPS_KEYS.has(key) || key.startsWith('GPS')) return 'gps';
  if (DEVICE_KEYS.has(key)) return 'device';
  if (SOFTWARE_KEYS.has(key)) return 'software';
  if (TIMESTAMP_KEYS.has(key)) return 'timestamp';
  if (LENS_KEYS.has(key)) return 'lens';
  return undefined;
}

function formatExifLocalDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatTagValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? String(val) : formatExifLocalDate(val);
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return String(val);
    return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(6)));
  }
  if (ArrayBuffer.isView(val)) {
    return `[Binary · ${val.byteLength} bytes]`;
  }
  if (Array.isArray(val)) {
    if (val.length > 12) {
      return `[${val.slice(0, 8).map(String).join(', ')}, … +${val.length - 8} more]`;
    }
    return val.map((item) => formatTagValue(item)).join(', ');
  }
  if (typeof val === 'object') {
    try {
      const str = JSON.stringify(val);
      return str.length > 160 ? `${str.slice(0, 157)}…` : str;
    } catch {
      return '[Object]';
    }
  }
  const str = String(val);
  return str.length > 220 ? `${str.slice(0, 217)}…` : str;
}

function inferSegment(key: string, segmentName?: string): string {
  if (segmentName) {
    const upper = segmentName.toUpperCase();
    if (upper === 'IHDR' && !STRUCTURAL_PNG_KEYS.has(key)) {
      return 'PNG';
    }
    return upper;
  }
  if (key.startsWith('GPS') || key === 'latitude' || key === 'longitude') return 'GPS';
  if (DEVICE_KEYS.has(key) || TIMESTAMP_KEYS.has(key) || LENS_KEYS.has(key)) return 'EXIF/IFD';
  if (key === 'CreatorTool' || key === 'Rating') return 'XMP';
  return 'META';
}

const EXIFR_PARSE_OPTIONS = {
  tiff: true,
  exif: true,
  gps: true,
  iptc: true,
  xmp: true,
  icc: true,
  jfif: true,
  ihdr: true,
  translateKeys: true,
  translateValues: true,
  reviveValues: true,
  mergeOutput: false,
} as const;

function isWebpBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  );
}

function isPngBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function stripOptionalExifPrefix(bytes: Uint8Array): Uint8Array {
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x45 && // E
    bytes[1] === 0x78 && // x
    bytes[2] === 0x69 && // i
    bytes[3] === 0x66 && // f
    bytes[4] === 0x00 &&
    bytes[5] === 0x00
  ) {
    return bytes.subarray(6);
  }
  return bytes;
}

function wrapInSyntheticJpeg(segments: { marker: number; payload: Uint8Array }[]): Uint8Array {
  let total = 4; // SOI (2) + EOI (2)
  for (const seg of segments) {
    total += 4 + seg.payload.byteLength;
  }
  const out = new Uint8Array(total);
  out[0] = 0xff;
  out[1] = 0xd8;
  let offset = 2;
  for (const seg of segments) {
    const len = seg.payload.byteLength + 2;
    out[offset] = 0xff;
    out[offset + 1] = seg.marker;
    out[offset + 2] = (len >>> 8) & 0xff;
    out[offset + 3] = len & 0xff;
    out.set(seg.payload, offset + 4);
    offset += 4 + seg.payload.byteLength;
  }
  out[offset] = 0xff;
  out[offset + 1] = 0xd9;
  return out;
}

function extractFallbackXmpTags(xmpBytes: Uint8Array): Record<string, string> {
  const xml = new TextDecoder('utf-8', { fatal: false }).decode(xmpBytes);
  const result: Record<string, string> = {};
  const attrRegex = /\b([a-zA-Z0-9_-]+):([A-Za-z][A-Za-z0-9_-]*)\s*=\s*"([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(xml)) !== null) {
    const [, prefix, local, value] = match;
    if (prefix === 'xmlns' || prefix === 'rdf' || local === 'about') continue;
    const trimmed = value.trim();
    if (trimmed && !result[local]) {
      result[local] = trimmed;
    }
  }
  const elemRegex = /<([a-zA-Z0-9_-]+):([A-Za-z][A-Za-z0-9_-]*)(?:\s[^>]*)?>([^<]+)<\/\1:\2>/g;
  while ((match = elemRegex.exec(xml)) !== null) {
    const [, prefix, local, value] = match;
    if (prefix === 'rdf') continue;
    const trimmed = value.trim();
    if (trimmed && !result[local]) {
      result[local] = trimmed;
    }
  }
  return result;
}

async function parseWebpMetadata(bytes: Uint8Array): Promise<{
  gpsResult?: { latitude?: number; longitude?: number; altitude?: number };
  parsedSegments?: Record<string, unknown>;
}> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let exifPayload: Uint8Array | null = null;
  let xmpPayload: Uint8Array | null = null;
  let iccpPayload: Uint8Array | null = null;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const fourcc = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3],
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (chunkSize > bytes.length - dataStart) break;
    const payload = bytes.subarray(dataStart, dataStart + chunkSize);

    if (fourcc === 'EXIF' && !exifPayload) {
      exifPayload = stripOptionalExifPrefix(payload);
    } else if (fourcc === 'XMP ' && !xmpPayload) {
      xmpPayload = payload;
    } else if (fourcc === 'ICCP' && !iccpPayload) {
      iccpPayload = payload;
    }

    const paddedSize = chunkSize + (chunkSize & 1);
    offset = dataStart + paddedSize;
  }

  let gpsResult: { latitude?: number; longitude?: number; altitude?: number } | undefined;
  const mergedSegments: Record<string, unknown> = {};

  if (exifPayload && exifPayload.byteLength >= 8) {
    try {
      gpsResult = await exifr.gps(exifPayload);
    } catch {
      gpsResult = undefined;
    }
    try {
      const exifParsed = await exifr.parse(exifPayload, EXIFR_PARSE_OPTIONS);
      if (exifParsed && typeof exifParsed === 'object') {
        Object.assign(mergedSegments, exifParsed);
      }
    } catch {
      // ignore malformed EXIF payload
    }
  }

  if (xmpPayload && xmpPayload.byteLength > 0) {
    const xmpPrefix = new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0');
    let parsedXmp = false;
    if (xmpPrefix.byteLength + xmpPayload.byteLength + 2 <= 0xffff) {
      const app1 = new Uint8Array(xmpPrefix.byteLength + xmpPayload.byteLength);
      app1.set(xmpPrefix, 0);
      app1.set(xmpPayload, xmpPrefix.byteLength);
      const synthJpeg = wrapInSyntheticJpeg([{ marker: 0xe1, payload: app1 }]);
      try {
        const xmpResult = await exifr.parse(synthJpeg, EXIFR_PARSE_OPTIONS);
        if (xmpResult && typeof xmpResult === 'object' && Object.keys(xmpResult).length > 0) {
          Object.assign(mergedSegments, xmpResult);
          parsedXmp = true;
        }
      } catch {
        // fall through to XML extractor
      }
    }
    if (!parsedXmp) {
      const fallback = extractFallbackXmpTags(xmpPayload);
      if (Object.keys(fallback).length > 0) {
        mergedSegments.xmp = fallback;
      }
    }
  }

  if (iccpPayload && iccpPayload.byteLength > 0) {
    const iccPrefix = new TextEncoder().encode('ICC_PROFILE\0');
    const maxChunk = 65500;
    const totalChunks = Math.ceil(iccpPayload.byteLength / maxChunk);
    if (totalChunks <= 255) {
      const segments: { marker: number; payload: Uint8Array }[] = [];
      for (let i = 0; i < totalChunks; i += 1) {
        const slice = iccpPayload.subarray(i * maxChunk, (i + 1) * maxChunk);
        const app2 = new Uint8Array(iccPrefix.byteLength + 2 + slice.byteLength);
        app2.set(iccPrefix, 0);
        app2[iccPrefix.byteLength] = i + 1;
        app2[iccPrefix.byteLength + 1] = totalChunks;
        app2.set(slice, iccPrefix.byteLength + 2);
        segments.push({ marker: 0xe2, payload: app2 });
      }
      try {
        const iccResult = await exifr.parse(wrapInSyntheticJpeg(segments), EXIFR_PARSE_OPTIONS);
        if (iccResult && typeof iccResult === 'object') {
          Object.assign(mergedSegments, iccResult);
        }
      } catch {
        // ignore malformed ICC
      }
    }
  }

  return {
    gpsResult,
    parsedSegments: Object.keys(mergedSegments).length > 0 ? mergedSegments : undefined,
  };
}

async function inflateZlib(compressed: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const ds = new DecompressionStream('deflate');
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const stream = new Blob([copy]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function extractPngExtraMetadata(
  bytes: Uint8Array,
  hasParsedXmp: boolean,
): Promise<{
  textTags: { key: string; value: string; segment: string }[];
  exifPayload: Uint8Array | null;
}> {
  const textTags: { key: string; value: string; segment: string }[] = [];
  let exifPayload: Uint8Array | null = null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const latin1 = new TextDecoder('iso-8859-1');
  const utf8 = new TextDecoder('utf-8', { fatal: false });

  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const len = view.getUint32(offset, false);
    const chunkType = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    const dataStart = offset + 8;
    if (len > bytes.length - dataStart - 4) break;
    const data = bytes.subarray(dataStart, dataStart + len);

    if (chunkType === 'tEXt') {
      const nullIdx = data.indexOf(0);
      if (nullIdx > 0) {
        const key = latin1.decode(data.subarray(0, nullIdx)).trim();
        const value = latin1.decode(data.subarray(nullIdx + 1)).trim();
        if (key && value) textTags.push({ key, value, segment: 'PNG' });
      }
    } else if (chunkType === 'zTXt') {
      const nullIdx = data.indexOf(0);
      if (nullIdx > 0 && nullIdx + 2 <= data.length && data[nullIdx + 1] === 0) {
        const key = latin1.decode(data.subarray(0, nullIdx)).trim();
        const inflated = await inflateZlib(data.subarray(nullIdx + 2));
        if (key && inflated) {
          const value = latin1.decode(inflated).trim();
          if (value) textTags.push({ key, value, segment: 'PNG' });
        }
      }
    } else if (chunkType === 'iTXt') {
      const nullIdx = data.indexOf(0);
      if (nullIdx > 0 && nullIdx + 3 <= data.length) {
        const key = latin1.decode(data.subarray(0, nullIdx)).trim();
        const compFlag = data[nullIdx + 1];
        const compMethod = data[nullIdx + 2];
        const langEnd = data.indexOf(0, nullIdx + 3);
        const transEnd = langEnd >= 0 ? data.indexOf(0, langEnd + 1) : -1;
        if (transEnd >= 0) {
          let rawText: Uint8Array | null = data.subarray(transEnd + 1);
          if (compFlag === 1) {
            rawText = compMethod === 0 ? await inflateZlib(rawText) : null;
          }
          if (key && rawText) {
            if (key === 'XML:com.adobe.xmp') {
              if (!hasParsedXmp) {
                const xmpFallback = extractFallbackXmpTags(rawText);
                for (const [xk, xv] of Object.entries(xmpFallback)) {
                  textTags.push({ key: xk, value: xv, segment: 'XMP' });
                }
              }
            } else {
              const value = utf8.decode(rawText).trim();
              if (value) textTags.push({ key, value, segment: 'PNG' });
            }
          }
        }
      }
    } else if (chunkType === 'tIME' && data.length === 7) {
      const year = (data[0] << 8) | data[1];
      const pad = (n: number) => String(n).padStart(2, '0');
      const formatted = `${year}-${pad(data[2])}-${pad(data[3])} ${pad(data[4])}:${pad(data[5])}:${pad(data[6])}`;
      textTags.push({ key: 'PNGModifyTime', value: formatted, segment: 'PNG' });
    } else if (chunkType === 'eXIf' && !exifPayload && data.length >= 8) {
      exifPayload = stripOptionalExifPrefix(data);
    } else if (chunkType === 'IEND') {
      break;
    }

    offset += 12 + len;
  }

  return { textTags, exifPayload };
}

export async function inspectImageMetadata(file: File | Blob): Promise<MetadataReport> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const isWebp = isWebpBytes(bytes);
  const isPng = !isWebp && isPngBytes(bytes);

  let gpsResult: { latitude?: number; longitude?: number; altitude?: number } | undefined;
  let parsedSegments: Record<string, unknown> | undefined;

  if (isWebp) {
    const webpMeta = await parseWebpMetadata(bytes);
    gpsResult = webpMeta.gpsResult;
    parsedSegments = webpMeta.parsedSegments;
  } else {
    try {
      gpsResult = await exifr.gps(bytes);
    } catch {
      gpsResult = undefined;
    }

    try {
      parsedSegments = await exifr.parse(bytes, EXIFR_PARSE_OPTIONS);
    } catch {
      parsedSegments = undefined;
    }
  }

  const tags: RawMetadataTag[] = [];
  const seenKeys = new Set<string>();

  const deviceSet = new Set<string>();
  const softwareSet = new Set<string>();
  const timestampSet = new Set<string>();
  const lensSet = new Set<string>();

  const pushTag = (key: string, rawValue: unknown, segmentName?: string) => {
    if (rawValue === undefined || rawValue === null) return;
    const formatted = formatTagValue(rawValue);
    if (!formatted) return;

    const rawSegment = segmentName ? segmentName.toUpperCase() : undefined;
    if (rawSegment === 'IHDR' && STRUCTURAL_PNG_KEYS.has(key)) {
      return;
    }
    const segment = inferSegment(key, segmentName);
    if (STRUCTURAL_CONTAINER_SEGMENTS.has(segment) || STRUCTURAL_PNG_KEYS.has(key)) {
      return;
    }
    const dedupeKey = `${segment}:${key.toLowerCase()}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);

    const riskCategory = classifyRisk(key);
    const isHighRisk = Boolean(riskCategory);

    if (riskCategory === 'device') deviceSet.add(`${key}: ${formatted}`);
    if (riskCategory === 'software') softwareSet.add(`${key}: ${formatted}`);
    if (riskCategory === 'timestamp') timestampSet.add(`${key}: ${formatted}`);
    if (riskCategory === 'lens') lensSet.add(`${key}: ${formatted}`);

    tags.push({
      key,
      segment,
      value: formatted,
      isHighRisk,
      riskCategory,
    });
  };

  if (parsedSegments && typeof parsedSegments === 'object') {
    for (const [segKey, segVal] of Object.entries(parsedSegments)) {
      if (
        segVal &&
        typeof segVal === 'object' &&
        !Array.isArray(segVal) &&
        !(segVal instanceof Date) &&
        !ArrayBuffer.isView(segVal)
      ) {
        for (const [innerKey, innerVal] of Object.entries(segVal as Record<string, unknown>)) {
          pushTag(innerKey, innerVal, segKey);
        }
      } else {
        pushTag(segKey, segVal);
      }
    }
  }

  if (isPng) {
    const hasParsedXmp = Boolean(parsedSegments && 'xmp' in parsedSegments);
    const pngExtra = await extractPngExtraMetadata(bytes, hasParsedXmp);
    for (const extra of pngExtra.textTags) {
      pushTag(extra.key, extra.value, extra.segment);
    }
    if (pngExtra.exifPayload && !gpsResult) {
      try {
        gpsResult = await exifr.gps(pngExtra.exifPayload);
      } catch {
        // ignore
      }
    }
  }

  if (
    gpsResult &&
    typeof gpsResult.latitude === 'number' &&
    typeof gpsResult.longitude === 'number' &&
    Number.isFinite(gpsResult.latitude) &&
    Number.isFinite(gpsResult.longitude)
  ) {
    pushTag('latitude', Number(gpsResult.latitude.toFixed(6)), 'GPS');
    pushTag('longitude', Number(gpsResult.longitude.toFixed(6)), 'GPS');
  }

  tags.sort((a, b) => {
    if (a.isHighRisk !== b.isHighRisk) return a.isHighRisk ? -1 : 1;
    return a.key.localeCompare(b.key);
  });

  const hasGpsCoords =
    Boolean(
      gpsResult &&
        typeof gpsResult.latitude === 'number' &&
        typeof gpsResult.longitude === 'number' &&
        Number.isFinite(gpsResult.latitude) &&
        Number.isFinite(gpsResult.longitude),
    ) || tags.some((t) => t.riskCategory === 'gps');

  const lat = gpsResult?.latitude;
  const lon = gpsResult?.longitude;
  const iccTagCount = tags.filter((t) => t.segment === 'ICC').length;
  const privacyTagCount = tags.length - iccTagCount;

  return {
    totalTags: tags.length,
    privacyTagCount,
    iccTagCount,
    highRiskCount: tags.filter((t) => t.isHighRisk).length,
    risks: {
      gps: {
        detected: hasGpsCoords,
        latitude: lat,
        longitude: lon,
        altitude: gpsResult?.altitude,
        display:
          typeof lat === 'number' && typeof lon === 'number'
            ? formatGpsCoordinates(lat, lon)
            : hasGpsCoords
              ? 'GPS IFD Present'
              : undefined,
      },
      device: { detected: deviceSet.size > 0, details: Array.from(deviceSet).slice(0, 4) },
      software: { detected: softwareSet.size > 0, details: Array.from(softwareSet).slice(0, 4) },
      timestamp: { detected: timestampSet.size > 0, details: Array.from(timestampSet).slice(0, 4) },
      lens: { detected: lensSet.size > 0, details: Array.from(lensSet).slice(0, 4) },
    },
    tags,
  };
}

function chooseCleanMimeType(originalType: string): { mimeType: string; ext: string } {
  const lower = originalType.toLowerCase();
  if (lower === 'image/jpeg' || lower === 'image/jpg') {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }
  if (lower === 'image/webp' && detectWebpEncodeSupport()) {
    return { mimeType: 'image/webp', ext: 'webp' };
  }
  return { mimeType: 'image/png', ext: 'png' };
}

export async function scrubImageMetadata(
  file: File,
  previousReport: MetadataReport,
): Promise<ScrubResult> {
  const loaded = await loadImageFromFile(file);
  try {
    const requested = chooseCleanMimeType(file.type);
    const { blob, width, height } = await reencodeImage(loaded.img, {
      mimeType: requested.mimeType,
      quality: 0.95,
      preserveExifFrom: null,
    });
    const { mimeType, ext } = resolveActualMimeAndExt(requested.mimeType, blob.type);

    const verifiedReport = await inspectImageMetadata(blob);
    const remainingTags = verifiedReport.privacyTagCount;

    return {
      blob,
      filename: buildOutputFilename(file.name, 'clean', ext),
      mimeType,
      width,
      height,
      originalSize: file.size,
      scrubbedSize: blob.size,
      removedCount: Math.max(previousReport.privacyTagCount - remainingTags, 0),
      gpsWiped: previousReport.risks.gps.detected,
      remainingTags,
      verifiedReport,
    };
  } finally {
    URL.revokeObjectURL(loaded.objectUrl);
  }
}
