import exifr from 'exifr';
import { buildOutputFilename, formatGpsCoordinates } from './format';
import { loadImageFromFile, reencodeImage } from './canvas';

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

const STRUCTURAL_CONTAINER_SEGMENTS = new Set(['IHDR', 'JFIF']);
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
  'Copyright',
  'ImageDescription',
  'UserComment',
]);

const TIMESTAMP_KEYS = new Set([
  'DateTimeOriginal',
  'CreateDate',
  'ModifyDate',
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
  if (segmentName) return segmentName.toUpperCase();
  if (key.startsWith('GPS') || key === 'latitude' || key === 'longitude') return 'GPS';
  if (DEVICE_KEYS.has(key) || TIMESTAMP_KEYS.has(key) || LENS_KEYS.has(key)) return 'EXIF/IFD';
  if (key === 'CreatorTool' || key === 'Rating') return 'XMP';
  return 'META';
}

export async function inspectImageMetadata(file: File | Blob): Promise<MetadataReport> {
  let gpsResult: { latitude?: number; longitude?: number; altitude?: number } | undefined;
  try {
    gpsResult = await exifr.gps(file);
  } catch {
    gpsResult = undefined;
  }

  let parsedSegments: Record<string, unknown> | undefined;
  try {
    parsedSegments = await exifr.parse(file, {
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
    });
  } catch {
    parsedSegments = undefined;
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

    const segment = inferSegment(key, segmentName);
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
  if (lower === 'image/webp') {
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
    const { mimeType, ext } = chooseCleanMimeType(file.type);
    const { blob, width, height } = await reencodeImage(loaded.img, {
      mimeType,
      quality: 0.95,
      preserveExifFrom: null,
    });

    const rawVerifiedReport = await inspectImageMetadata(blob);
    const verifiedTags = rawVerifiedReport.tags.filter(
      (t) => !STRUCTURAL_CONTAINER_SEGMENTS.has(t.segment) && !STRUCTURAL_PNG_KEYS.has(t.key),
    );
    const iccTagCount = verifiedTags.filter((t) => t.segment === 'ICC').length;
    const privacyTagCount = verifiedTags.length - iccTagCount;
    const verifiedReport: MetadataReport = {
      totalTags: verifiedTags.length,
      privacyTagCount,
      iccTagCount,
      highRiskCount: verifiedTags.filter((t) => t.isHighRisk).length,
      risks: rawVerifiedReport.risks,
      tags: verifiedTags,
    };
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
