import UPNG from 'upng-js';

export function disposeCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

export interface LoadedImage {
  img: HTMLImageElement;
  objectUrl: string;
  width: number;
  height: number;
}

export async function loadImageFromFile(file: File | Blob): Promise<LoadedImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode image file.'));
      el.src = objectUrl;
    });
    return {
      img,
      objectUrl,
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export async function validateImageFile(file: File | Blob): Promise<boolean> {
  try {
    const loaded = await loadImageFromFile(file);
    URL.revokeObjectURL(loaded.objectUrl);
    return loaded.width > 0 && loaded.height > 0;
  } catch {
    return false;
  }
}

export function detectCanvasEncodeSupport(mimeType: string): boolean {
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 2;
  try {
    const dataUrl = canvas.toDataURL(mimeType);
    return dataUrl.startsWith(`data:${mimeType}`);
  } catch {
    return false;
  } finally {
    disposeCanvas(canvas);
  }
}

export function detectAvifEncodeSupport(): boolean {
  return detectCanvasEncodeSupport('image/avif');
}

export function detectWebpEncodeSupport(): boolean {
  return detectCanvasEncodeSupport('image/webp');
}

export function resolveActualMimeAndExt(
  requestedMime: string,
  actualBlobType?: string,
): { mimeType: string; ext: string } {
  const effective = (actualBlobType && actualBlobType.startsWith('image/')
    ? actualBlobType
    : requestedMime
  ).toLowerCase();
  if (effective === 'image/jpeg' || effective === 'image/jpg') {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }
  if (effective === 'image/webp') {
    return { mimeType: 'image/webp', ext: 'webp' };
  }
  if (effective === 'image/avif') {
    return { mimeType: 'image/avif', ext: 'avif' };
  }
  return { mimeType: 'image/png', ext: 'png' };
}

/**
 * Extracts raw APP1 EXIF segment from a JPEG byte buffer so it can optionally be preserved
 * when the user turns OFF "Strip EXIF Metadata" on JPEG -> JPEG compression.
 */
export function extractJpegExifSegment(buffer: ArrayBuffer): Uint8Array | null {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) break; // SOS or EOI
    const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segLen < 2 || offset + 2 + segLen > bytes.length) break;

    if (
      marker === 0xe1 &&
      segLen >= 8 &&
      bytes[offset + 4] === 0x45 && // E
      bytes[offset + 5] === 0x78 && // x
      bytes[offset + 6] === 0x69 && // i
      bytes[offset + 7] === 0x66 && // f
      bytes[offset + 8] === 0x00 &&
      bytes[offset + 9] === 0x00
    ) {
      return bytes.slice(offset, offset + 2 + segLen);
    }
    offset += 2 + segLen;
  }
  return null;
}

/**
 * Resets EXIF IFD0 Orientation tag (0x0112) to 1 (Normal) inside an APP1 segment so
 * re-encoded pixels (already auto-oriented by HTML5 Canvas drawImage) are not double-rotated.
 */
export function normalizeExifOrientation(app1Segment: Uint8Array): Uint8Array {
  const out = app1Segment.slice();
  // Minimum header: FF E1 (2) + len (2) + "Exif\0\0" (6) + TIFF header (8) = 18 bytes
  if (out.length < 18) return out;
  const tiffStart = 10;
  const b0 = out[tiffStart];
  const b1 = out[tiffStart + 1];
  const littleEndian = b0 === 0x49 && b1 === 0x49; // 'II'
  const bigEndian = b0 === 0x4d && b1 === 0x4d; // 'MM'
  if (!littleEndian && !bigEndian) return out;

  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  if (view.getUint16(tiffStart + 2, littleEndian) !== 42) return out;

  const ifd0RelOffset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Pos = tiffStart + ifd0RelOffset;
  if (ifd0Pos + 2 > out.length) return out;

  const entryCount = view.getUint16(ifd0Pos, littleEndian);
  for (let i = 0; i < entryCount; i += 1) {
    const entryPos = ifd0Pos + 2 + i * 12;
    if (entryPos + 12 > out.length) break;
    const tag = view.getUint16(entryPos, littleEndian);
    if (tag === 0x0112) {
      const type = view.getUint16(entryPos + 2, littleEndian);
      const count = view.getUint32(entryPos + 4, littleEndian);
      if (type === 3 && count >= 1) {
        // SHORT (2 bytes)
        view.setUint16(entryPos + 8, 1, littleEndian);
      } else if (type === 4 && count >= 1) {
        // LONG (4 bytes)
        view.setUint32(entryPos + 8, 1, littleEndian);
      }
      break;
    }
  }
  return out;
}

export function injectJpegExifSegment(jpegBytes: Uint8Array, app1Segment: Uint8Array): Uint8Array {
  if (jpegBytes.length < 2 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return jpegBytes;
  }
  const output = new Uint8Array(jpegBytes.length + app1Segment.length);
  output.set(jpegBytes.subarray(0, 2), 0);
  output.set(app1Segment, 2);
  output.set(jpegBytes.subarray(2), 2 + app1Segment.length);
  return output;
}

const PNG_META_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

/**
 * Inspects a PNG byte buffer for embedded text/EXIF/timestamp metadata chunks.
 */
export function pngHasMetadata(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 8) return true;
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== sig[i]) return true;
  }

  const view = new DataView(buffer);
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const len = view.getUint32(offset, false);
    const chunkType = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    if (PNG_META_CHUNKS.has(chunkType)) {
      return true;
    }
    if (chunkType === 'IEND') {
      return false;
    }
    offset += 12 + len;
  }
  return false;
}

/**
 * Maps normalized quality (0.10..1.00) to UPNG color palette size.
 * Returns 0 (lossless 32-bit PNG) at >= 100%, or 16..256 indexed colors for 10%..99%.
 */
export function qualityToPngColors(quality: number): number {
  const pct = Math.round(quality * 100);
  if (pct >= 100) return 0;
  const clamped = Math.max(10, Math.min(99, pct));
  return Math.max(16, Math.min(256, Math.round(16 + ((clamped - 10) / 89) * 240)));
}

export interface ReencodeOptions {
  mimeType: string;
  quality?: number;
  maxWidth?: number;
  maxHeight?: number;
  preserveExifFrom?: ArrayBuffer | null;
}

export async function reencodeImage(
  img: HTMLImageElement,
  options: ReencodeOptions,
): Promise<{ blob: Blob; width: number; height: number }> {
  let targetW = img.naturalWidth;
  let targetH = img.naturalHeight;

  if (options.maxWidth && options.maxWidth > 0 && targetW > options.maxWidth) {
    const ratio = options.maxWidth / targetW;
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }
  if (options.maxHeight && options.maxHeight > 0 && targetH > options.maxHeight) {
    const ratio = options.maxHeight / targetH;
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    disposeCanvas(canvas);
    throw new Error('2D canvas context unavailable.');
  }

  if (options.mimeType === 'image/jpeg') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);

  try {
    const pngColors =
      options.mimeType === 'image/png' ? qualityToPngColors(options.quality ?? 1) : 0;

    let blob: Blob;
    if (options.mimeType === 'image/png' && pngColors > 0) {
      const imageData = ctx.getImageData(0, 0, targetW, targetH);
      const encoded = UPNG.encode([imageData.data.buffer], targetW, targetH, pngColors);
      blob = new Blob([encoded], { type: 'image/png' });
    } else {
      const canvasBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => {
            if (!result) {
              reject(new Error(`Browser failed to encode ${options.mimeType}.`));
              return;
            }
            resolve(result);
          },
          options.mimeType,
          options.mimeType === 'image/png' ? undefined : options.quality ?? 0.85,
        );
      });

      if (options.mimeType === 'image/png') {
        const imageData = ctx.getImageData(0, 0, targetW, targetH);
        const encoded = UPNG.encode([imageData.data.buffer], targetW, targetH, 0);
        const upngBlob = new Blob([encoded], { type: 'image/png' });
        blob = upngBlob.size < canvasBlob.size ? upngBlob : canvasBlob;
      } else {
        blob = canvasBlob;
      }
    }

    if (options.mimeType === 'image/jpeg' && options.preserveExifFrom) {
      const exifSeg = extractJpegExifSegment(options.preserveExifFrom);
      if (exifSeg) {
        const normalizedExif = normalizeExifOrientation(exifSeg);
        const encodedBuf = new Uint8Array(await blob.arrayBuffer());
        const merged = injectJpegExifSegment(encodedBuf, normalizedExif);
        const ab = new ArrayBuffer(merged.byteLength);
        new Uint8Array(ab).set(merged);
        blob = new Blob([ab], { type: 'image/jpeg' });
      }
    }

    return { blob, width: targetW, height: targetH };
  } finally {
    disposeCanvas(canvas);
  }
}

export interface TargetSizeOptions extends Omit<ReencodeOptions, 'quality'> {
  targetBytes: number;
  allowAutoResize?: boolean;
}

export interface TargetSizeResult {
  blob: Blob;
  width: number;
  height: number;
  quality: number;
  metTarget: boolean;
  downscaled: boolean;
}

/**
 * Binary-searches quality (and optionally falls back to downscaling when `allowAutoResize` is true)
 * so the encoded image fits at or under `targetBytes` completely inside browser memory.
 */
export async function reencodeToTargetSize(
  img: HTMLImageElement,
  options: TargetSizeOptions,
): Promise<TargetSizeResult> {
  const { targetBytes, allowAutoResize = false, ...baseOpts } = options;
  const initialQuality = baseOpts.mimeType === 'image/png' ? 1.0 : 0.98;
  const first = await reencodeImage(img, { ...baseOpts, quality: initialQuality });

  if (first.blob.size <= targetBytes) {
    return { ...first, quality: initialQuality, metTarget: true, downscaled: false };
  }

  let low = 0.1;
  let high = baseOpts.mimeType === 'image/png' ? 0.99 : 0.98;
  let bestFit: (TargetSizeResult & { q: number }) | null = null;
  let smallest: TargetSizeResult = {
    ...first,
    quality: initialQuality,
    metTarget: false,
    downscaled: false,
  };

  for (let i = 0; i < 6; i += 1) {
    const mid = Math.round(((low + high) / 2) * 100) / 100;
    const candidate = await reencodeImage(img, { ...baseOpts, quality: mid });

    if (candidate.blob.size < smallest.blob.size) {
      smallest = { ...candidate, quality: mid, metTarget: false, downscaled: false };
    }

    if (candidate.blob.size <= targetBytes) {
      bestFit = { ...candidate, quality: mid, metTarget: true, downscaled: false, q: mid };
      low = Math.min(high, Math.round((mid + 0.01) * 100) / 100);
    } else {
      high = Math.max(low, Math.round((mid - 0.01) * 100) / 100);
    }
    if (low > high) break;
  }

  if (bestFit) {
    return {
      blob: bestFit.blob,
      width: bestFit.width,
      height: bestFit.height,
      quality: bestFit.q,
      metTarget: true,
      downscaled: false,
    };
  }

  if (smallest.quality > 0.1) {
    const floorCandidate = await reencodeImage(img, { ...baseOpts, quality: 0.1 });
    if (floorCandidate.blob.size <= targetBytes) {
      return {
        ...floorCandidate,
        quality: 0.1,
        metTarget: true,
        downscaled: false,
      };
    }
    if (floorCandidate.blob.size < smallest.blob.size) {
      smallest = {
        ...floorCandidate,
        quality: 0.1,
        metTarget: false,
        downscaled: false,
      };
    }
  }

  if (!allowAutoResize) {
    return smallest;
  }

  // Gentle downscale fallback when lowest quality alone still exceeds targetBytes
  const baseW = Math.min(img.naturalWidth, baseOpts.maxWidth || img.naturalWidth);
  const baseH = Math.min(img.naturalHeight, baseOpts.maxHeight || img.naturalHeight);
  const fallbackSteps: [number, number][] = [
    [0.78, 0.65],
    [0.6, 0.35],
    [0.45, 0.2],
  ];

  for (const [scale, fallbackQ] of fallbackSteps) {
    const candidate = await reencodeImage(img, {
      ...baseOpts,
      quality: fallbackQ,
      maxWidth: Math.max(16, Math.round(baseW * scale)),
      maxHeight: Math.max(16, Math.round(baseH * scale)),
    });
    if (candidate.blob.size <= targetBytes) {
      return {
        ...candidate,
        quality: fallbackQ,
        metTarget: true,
        downscaled: true,
      };
    }
    if (candidate.blob.size < smallest.blob.size) {
      smallest = {
        ...candidate,
        quality: fallbackQ,
        metTarget: false,
        downscaled: true,
      };
    }
  }

  return smallest;
}
