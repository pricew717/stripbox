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

export function detectAvifEncodeSupport(): boolean {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 2;
  try {
    const dataUrl = canvas.toDataURL('image/avif');
    return dataUrl.startsWith('data:image/avif');
  } catch {
    return false;
  } finally {
    disposeCanvas(canvas);
  }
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
    let blob = await new Promise<Blob>((resolve, reject) => {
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

    if (options.mimeType === 'image/jpeg' && options.preserveExifFrom) {
      const exifSeg = extractJpegExifSegment(options.preserveExifFrom);
      if (exifSeg) {
        const encodedBuf = new Uint8Array(await blob.arrayBuffer());
        const merged = injectJpegExifSegment(encodedBuf, exifSeg);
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
