import { disposeCanvas } from './canvas';

function encodeAscii(str: string): Uint8Array {
  const bytes = new Uint8Array(str.length + 1);
  for (let i = 0; i < str.length; i += 1) {
    bytes[i] = str.charCodeAt(i) & 0x7f;
  }
  bytes[str.length] = 0;
  return bytes;
}

function encodeRationals(pairs: [number, number][]): Uint8Array {
  const buf = new Uint8Array(pairs.length * 8);
  const view = new DataView(buf.buffer);
  pairs.forEach(([num, den], idx) => {
    view.setUint32(idx * 8, num, false);
    view.setUint32(idx * 8 + 4, den, false);
  });
  return buf;
}

function buildExifApp1Segment(): Uint8Array {
  const parts: { off: number; data: Uint8Array }[] = [];
  let cursor = 8; // Big-Endian TIFF header ('MM', 0x002A, offset=8)

  const alloc = (data: Uint8Array): number => {
    const off = cursor;
    parts.push({ off, data });
    cursor += data.length;
    if (cursor % 2 === 1) {
      parts.push({ off: cursor, data: new Uint8Array([0]) });
      cursor += 1;
    }
    return off;
  };

  const ifd0Off = cursor;
  cursor += 2 + 5 * 12 + 4;

  const exifOff = cursor;
  cursor += 2 + 2 * 12 + 4;

  const gpsOff = cursor;
  cursor += 2 + 4 * 12 + 4;

  const makeBytes = encodeAscii('Fujifilm');
  const makeOff = alloc(makeBytes);
  const modelBytes = encodeAscii('X-T5');
  const modelOff = alloc(modelBytes);
  const swBytes = encodeAscii('Capture One 16');
  const swOff = alloc(swBytes);

  const dtBytes = encodeAscii('2026:11:14 18:42:10');
  const dtOff = alloc(dtBytes);
  const snBytes = encodeAscii('3A098214');
  const snOff = alloc(snBytes);

  // Synthetic San Francisco coordinates: 37.7749° N, 122.4194° W
  const latBytes = encodeRationals([
    [37, 1],
    [46, 1],
    [2964, 100],
  ]);
  const latOff = alloc(latBytes);
  const lonBytes = encodeRationals([
    [122, 1],
    [25, 1],
    [984, 100],
  ]);
  const lonOff = alloc(lonBytes);

  const tiff = new Uint8Array(cursor);
  const view = new DataView(tiff.buffer);
  tiff[0] = 0x4d; // 'M'
  tiff[1] = 0x4d; // 'M'
  view.setUint16(2, 42, false);
  view.setUint32(4, ifd0Off, false);

  interface IfdEntry {
    tag: number;
    type: number;
    count: number;
    valOrOff?: number;
    inlineAscii?: string;
  }

  const writeIfd = (baseOff: number, entries: IfdEntry[]) => {
    const sorted = [...entries].sort((a, b) => a.tag - b.tag);
    view.setUint16(baseOff, sorted.length, false);
    sorted.forEach((entry, idx) => {
      const p = baseOff + 2 + idx * 12;
      view.setUint16(p, entry.tag, false);
      view.setUint16(p + 2, entry.type, false);
      view.setUint32(p + 4, entry.count, false);
      if (entry.inlineAscii) {
        for (let i = 0; i < 4; i += 1) {
          tiff[p + 8 + i] = i < entry.inlineAscii.length ? entry.inlineAscii.charCodeAt(i) : 0;
        }
      } else {
        view.setUint32(p + 8, entry.valOrOff ?? 0, false);
      }
    });
    view.setUint32(baseOff + 2 + sorted.length * 12, 0, false);
  };

  writeIfd(ifd0Off, [
    { tag: 0x010f, type: 2, count: makeBytes.length, valOrOff: makeOff },
    { tag: 0x0110, type: 2, count: modelBytes.length, valOrOff: modelOff },
    { tag: 0x0131, type: 2, count: swBytes.length, valOrOff: swOff },
    { tag: 0x8769, type: 4, count: 1, valOrOff: exifOff },
    { tag: 0x8825, type: 4, count: 1, valOrOff: gpsOff },
  ]);

  writeIfd(exifOff, [
    { tag: 0x9003, type: 2, count: dtBytes.length, valOrOff: dtOff },
    { tag: 0xa431, type: 2, count: snBytes.length, valOrOff: snOff },
  ]);

  writeIfd(gpsOff, [
    { tag: 0x0001, type: 2, count: 2, inlineAscii: 'N' },
    { tag: 0x0002, type: 5, count: 3, valOrOff: latOff },
    { tag: 0x0003, type: 2, count: 2, inlineAscii: 'W' },
    { tag: 0x0004, type: 5, count: 3, valOrOff: lonOff },
  ]);

  for (const part of parts) {
    tiff.set(part.data, part.off);
  }

  const exifPrefix = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"
  const app1Len = 2 + exifPrefix.length + tiff.length;
  const app1 = new Uint8Array(2 + app1Len);
  const app1View = new DataView(app1.buffer);
  app1View.setUint16(0, 0xffe1, false);
  app1View.setUint16(2, app1Len, false);
  app1.set(exifPrefix, 4);
  app1.set(tiff, 4 + exifPrefix.length);
  return app1;
}

/**
 * Generates an in-memory synthetic JPEG file with embedded fake EXIF/GPS metadata
 * so visitors can test StripBox inspection, redaction, and scrubbing 100% offline.
 */
export async function createSampleImageFile(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 800;

  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    // Clean warm architectural studio backdrop
    ctx.fillStyle = '#F2F2EE';
    ctx.fillRect(0, 0, 1200, 800);

    // Subtle grid lines
    ctx.strokeStyle = '#E4E4DF';
    ctx.lineWidth = 1;
    for (let x = 0; x <= 1200; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 800);
      ctx.stroke();
    }
    for (let y = 0; y <= 800; y += 60) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(1200, y);
      ctx.stroke();
    }

    // Card framing (synthetic studio reference sheet — ideal for testing both EXIF & Redact)
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(140, 140, 920, 520);
    ctx.strokeStyle = '#D4D4CE';
    ctx.lineWidth = 2;
    ctx.strokeRect(140, 140, 920, 520);

    // Top studio strip
    ctx.fillStyle = '#18181B';
    ctx.fillRect(140, 140, 920, 72);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 22px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('SYNTHETIC SAMPLE · SAFE TO TEST', 180, 184);

    // Placeholder graphic blocks & synthetic text lines for Redact practice
    ctx.fillStyle = '#E4E4DF';
    ctx.fillRect(180, 260, 340, 280);
    ctx.fillStyle = '#18181B';
    ctx.fillRect(310, 360, 80, 80);

    ctx.fillStyle = '#18181B';
    ctx.font = '600 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText('Demo Pass · Visitor #0419', 560, 300);

    ctx.fillStyle = '#52525B';
    ctx.font = '500 20px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('REF ID:  DEMO-4820-9912', 560, 370);
    ctx.fillText('CAMERA:  Fujifilm X-T5', 560, 416);
    ctx.fillText('GPS:     37.7749 N, 122.4194 W', 560, 462);
    ctx.fillText('DATE:    2026-11-14 18:42:10', 560, 508);

    const rawBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to generate sample JPEG'))),
        'image/jpeg',
        0.9,
      );
    });

    const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
    if (rawBytes[0] !== 0xff || rawBytes[1] !== 0xd8) {
      throw new Error('Unexpected JPEG header');
    }

    const exifSegment = buildExifApp1Segment();
    const merged = new Uint8Array(rawBytes.length + exifSegment.length);
    merged.set(rawBytes.subarray(0, 2), 0);
    merged.set(exifSegment, 2);
    merged.set(rawBytes.subarray(2), 2 + exifSegment.length);

    return new File([merged], 'sample-photo.jpg', { type: 'image/jpeg' });
  } finally {
    disposeCanvas(canvas);
  }
}
