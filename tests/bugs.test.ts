import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFStream,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib';
import { resolveActualMimeAndExt } from '../src/utils/canvas.ts';
import { inspectImageMetadata } from '../src/utils/exif.ts';
import { getDefaultOutputBaseName, sanitizeFinalFilename } from '../src/utils/format.ts';
import {
  exportSanitizedPdf,
  extractPdfMetadata,
  type LoadedPdfSource,
  type PdfPageItem,
} from '../src/utils/pdf.ts';

// --- Binary Fixture Builders ---

function buildMinimalTiffWithGpsAndMake(): Uint8Array {
  // Little-endian TIFF with IFD0: Make ("TestCam\0"), Model ("ModelX\0"), GPSInfoIFDPointer
  // GPS IFD: GPSLatitudeRef ("N\0"), GPSLatitude (41 deg 0 min 0 sec), GPSLongitudeRef ("E\0"), GPSLongitude (29 deg 0 min 0 sec)
  const buf = Buffer.alloc(256, 0);
  // Header
  buf.write('II', 0, 'ascii');
  buf.writeUInt16LE(42, 2);
  buf.writeUInt32LE(8, 4); // IFD0 offset = 8

  // IFD0 at offset 8: 3 entries (3*12 = 36 bytes) + 2 + 4 = 42 bytes -> ends at 50
  buf.writeUInt16LE(3, 8);
  let pos = 10;

  // Entry 1: Make (0x010F), ASCII (2), count 8, offset 60
  buf.writeUInt16LE(0x010f, pos);
  buf.writeUInt16LE(2, pos + 2);
  buf.writeUInt32LE(8, pos + 4);
  buf.writeUInt32LE(60, pos + 8);
  pos += 12;

  // Entry 2: Model (0x0110), ASCII (2), count 7, offset 70
  buf.writeUInt16LE(0x0110, pos);
  buf.writeUInt16LE(2, pos + 2);
  buf.writeUInt32LE(7, pos + 4);
  buf.writeUInt32LE(70, pos + 8);
  pos += 12;

  // Entry 3: GPSInfoIFDPointer (0x8825), LONG (4), count 1, offset 80
  buf.writeUInt16LE(0x8825, pos);
  buf.writeUInt16LE(4, pos + 2);
  buf.writeUInt32LE(1, pos + 4);
  buf.writeUInt32LE(80, pos + 8);
  pos += 12;

  buf.writeUInt32LE(0, pos); // next IFD = 0

  buf.write('TestCam\0', 60, 'ascii');
  buf.write('ModelX\0', 70, 'ascii');

  // GPS IFD at offset 80: 4 entries -> 2 + 48 + 4 = 54 bytes -> ends at 134
  buf.writeUInt16LE(4, 80);
  let gpos = 82;

  // GPSLatitudeRef (0x0001), ASCII (2), count 2, inline "N\0"
  buf.writeUInt16LE(0x0001, gpos);
  buf.writeUInt16LE(2, gpos + 2);
  buf.writeUInt32LE(2, gpos + 4);
  buf.write('N\0\0\0', gpos + 8, 'ascii');
  gpos += 12;

  // GPSLatitude (0x0002), RATIONAL (5), count 3, offset 140
  buf.writeUInt16LE(0x0002, gpos);
  buf.writeUInt16LE(5, gpos + 2);
  buf.writeUInt32LE(3, gpos + 4);
  buf.writeUInt32LE(140, gpos + 8);
  gpos += 12;

  // GPSLongitudeRef (0x0003), ASCII (2), count 2, inline "E\0"
  buf.writeUInt16LE(0x0003, gpos);
  buf.writeUInt16LE(2, gpos + 2);
  buf.writeUInt32LE(2, gpos + 4);
  buf.write('E\0\0\0', gpos + 8, 'ascii');
  gpos += 12;

  // GPSLongitude (0x0004), RATIONAL (5), count 3, offset 164
  buf.writeUInt16LE(0x0004, gpos);
  buf.writeUInt16LE(5, gpos + 2);
  buf.writeUInt32LE(3, gpos + 4);
  buf.writeUInt32LE(164, gpos + 8);
  gpos += 12;

  buf.writeUInt32LE(0, gpos); // next IFD

  // Lat 41 deg 0 min 0 sec
  buf.writeUInt32LE(41, 140);
  buf.writeUInt32LE(1, 144);
  buf.writeUInt32LE(0, 148);
  buf.writeUInt32LE(1, 152);
  buf.writeUInt32LE(0, 156);
  buf.writeUInt32LE(1, 160);

  // Lon 29 deg 0 min 0 sec
  buf.writeUInt32LE(29, 164);
  buf.writeUInt32LE(1, 168);
  buf.writeUInt32LE(0, 172);
  buf.writeUInt32LE(1, 176);
  buf.writeUInt32LE(0, 180);
  buf.writeUInt32LE(1, 184);

  return new Uint8Array(buf.subarray(0, 192));
}

function buildWebpWithMetadata(options: {
  exifPrefix?: boolean;
  includeXmp?: boolean;
} = {}): Uint8Array {
  const riffHeader = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'ascii');
  const vp8x = Buffer.alloc(18);
  vp8x.write('VP8X', 0, 'ascii');
  vp8x.writeUInt32LE(10, 4);
  vp8x[8] = 0x08 | (options.includeXmp ? 0x04 : 0);

  const tiff = Buffer.from(buildMinimalTiffWithGpsAndMake());
  const exifData = options.exifPrefix
    ? Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiff])
    : tiff;
  const exifChunk = Buffer.alloc(8 + exifData.length + (exifData.length % 2));
  exifChunk.write('EXIF', 0, 'ascii');
  exifChunk.writeUInt32LE(exifData.length, 4);
  exifData.copy(exifChunk, 8);

  const parts = [riffHeader, vp8x, exifChunk];

  if (options.includeXmp) {
    const xmpStr =
      '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
      '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
      '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="SecretEditor 9.0"/>' +
      '</rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
    const xmpBuf = Buffer.from(xmpStr, 'utf8');
    const xmpChunk = Buffer.alloc(8 + xmpBuf.length + (xmpBuf.length % 2));
    xmpChunk.write('XMP ', 0, 'ascii');
    xmpChunk.writeUInt32LE(xmpBuf.length, 4);
    xmpBuf.copy(xmpChunk, 8);
    parts.push(xmpChunk);
  }

  const webp = Buffer.concat(parts);
  webp.writeUInt32LE(webp.length - 8, 4);
  return new Uint8Array(webp);
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([t, Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function buildPngWithTextChunks(): Uint8Array {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const idat = zlib.deflateSync(Buffer.from([0, 255, 0, 0]));
  const text1 = Buffer.from('Author\0Jane Doe', 'latin1');
  const text2 = Buffer.from('Comment\0Internal secret note', 'latin1');
  const text3 = Buffer.from('Software\0SecretDraw 3.0', 'latin1');
  const ztxt = Buffer.concat([
    Buffer.from('Description\0', 'latin1'),
    Buffer.from([0]),
    zlib.deflateSync(Buffer.from('Compressed Secret Description')),
  ]);
  const itxt = Buffer.from('Copyright\0\0\0\0\0© 2026 Secret Corp', 'utf8');
  const time = Buffer.from([0x07, 0xea, 12, 21, 10, 30, 0]);
  return new Uint8Array(
    Buffer.concat([
      sig,
      pngChunk('IHDR', ihdr),
      pngChunk('tEXt', text1),
      pngChunk('tEXt', text2),
      pngChunk('tEXt', text3),
      pngChunk('zTXt', ztxt),
      pngChunk('iTXt', itxt),
      pngChunk('tIME', time),
      pngChunk('IDAT', idat),
      pngChunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

function buildMinimalJpegWithExifAndComment(): Uint8Array {
  // Valid minimal 1x1 JPEG with APP1 EXIF (GPS+Make) and COM comment
  const tiff = Buffer.from(buildMinimalTiffWithGpsAndMake());
  const app1Payload = Buffer.concat([Buffer.from('Exif\0\0', 'ascii'), tiff]);
  const app1Header = Buffer.alloc(4);
  app1Header[0] = 0xff;
  app1Header[1] = 0xe1;
  app1Header.writeUInt16BE(app1Payload.length + 2, 2);

  const comText = Buffer.from('SECRET JPEG COMMENT', 'ascii');
  const comHeader = Buffer.alloc(4);
  comHeader[0] = 0xff;
  comHeader[1] = 0xfe;
  comHeader.writeUInt16BE(comText.length + 2, 2);

  // Minimal valid baseline 1x1 gray JPEG body (DQT, SOF0, DHT, SOS, entropy, EOI)
  const baseBody = Buffer.from([
    // DQT
    0xff, 0xdb, 0x00, 0x43, 0x00,
    ...new Array(64).fill(1),
    // SOF0 1x1 1 component
    0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
    // DHT DC
    0xff, 0xc4, 0x00, 0x14, 0x00,
    0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00,
    // DHT AC
    0xff, 0xc4, 0x00, 0x14, 0x10,
    0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    0x00,
    // SOS
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    0x7f, 0xff, 0xd9,
  ]);

  return new Uint8Array(
    Buffer.concat([Buffer.from([0xff, 0xd8]), app1Header, app1Payload, comHeader, comText, baseBody]),
  );
}

function makeSource(sourceId: string, bytes: Uint8Array, pageCount: number): {
  sources: Map<string, LoadedPdfSource>;
  pages: PdfPageItem[];
} {
  const pages: PdfPageItem[] = [];
  for (let i = 0; i < pageCount; i += 1) {
    pages.push({
      id: `${sourceId}-p${i}`,
      sourceId,
      sourceName: `${sourceId}.pdf`,
      pageIndex: i,
      rotationDelta: 0,
      thumbnailUrl: '',
      widthPt: 400,
      heightPt: 400,
    });
  }
  const sources = new Map<string, LoadedPdfSource>([
    [
      sourceId,
      {
        sourceId,
        fileName: `${sourceId}.pdf`,
        fileSize: bytes.byteLength,
        bytes,
        metadata: {
          title: '',
          author: '',
          subject: '',
          creator: '',
          producer: '',
          keywords: '',
          creationDate: '',
          modificationDate: '',
          xmpMetadata: '',
        },
        pages,
      },
    ],
  ]);
  return { sources, pages };
}

// --- TESTS ---

test('Bug #3: WebP EXIF/GPS and XMP metadata are detected', async () => {
  const webp = buildWebpWithMetadata({ includeXmp: true });
  const report = await inspectImageMetadata(new Blob([webp], { type: 'image/webp' }));
  assert.equal(report.risks.gps.detected, true, 'GPS should be detected in WebP');
  assert.equal(Math.round(report.risks.gps.latitude ?? 0), 41);
  assert.equal(Math.round(report.risks.gps.longitude ?? 0), 29);
  assert.equal(report.risks.device.detected, true, 'Camera Make/Model should be detected in WebP');
  assert.ok(
    report.tags.some((t) => t.value.includes('SecretEditor')),
    'XMP CreatorTool should be detected in WebP',
  );
  assert.ok(report.privacyTagCount >= 4, `Expected >=4 privacy tags, got ${report.privacyTagCount}`);

  // Also test non-standard Exif\0\0 prefixed EXIF chunk in WebP
  const webpPrefixed = buildWebpWithMetadata({ exifPrefix: true });
  const reportPrefixed = await inspectImageMetadata(new Blob([webpPrefixed], { type: 'image/webp' }));
  assert.equal(reportPrefixed.risks.gps.detected, true, 'GPS should be detected with Exif\\0\\0 prefix');
});

test('Bug #4: PNG tEXt, zTXt, iTXt, and tIME metadata are exposed while structural IHDR keys stay hidden', async () => {
  const png = buildPngWithTextChunks();
  const report = await inspectImageMetadata(new Blob([png], { type: 'image/png' }));

  const keys = new Set(report.tags.map((t) => t.key));
  assert.ok(keys.has('Author'), 'PNG tEXt Author should be detected');
  assert.ok(keys.has('Comment'), 'PNG tEXt Comment should be detected');
  assert.ok(keys.has('Software'), 'PNG tEXt Software should be detected');
  assert.ok(keys.has('Description'), 'PNG zTXt Description should be detected');
  assert.ok(keys.has('Copyright'), 'PNG iTXt Copyright should be detected');
  assert.ok(report.risks.timestamp.detected, 'PNG tIME timestamp should be detected');

  // Structural PNG keys must still NOT be shown
  assert.equal(keys.has('ImageWidth'), false);
  assert.equal(keys.has('BitDepth'), false);
  assert.equal(keys.has('ColorType'), false);
});

test('Bug #5: Deleted PDF page is NOT leaked into output when linked from a kept page', async () => {
  const doc = await PDFDocument.create();
  const p1 = doc.addPage([200, 200]);
  const p2 = doc.addPage([200, 200]);
  p1.drawText('KEPT PAGE 1');
  p2.drawText('TOP SECRET DELETED PAGE');

  const linkDirect = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [0, 0, 50, 50],
    Dest: [p2.ref, PDFName.of('Fit')],
  });
  const linkAction = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Link',
    Rect: [60, 0, 100, 50],
    A: {
      S: PDFName.of('GoTo'),
      D: [p2.ref, PDFName.of('Fit')],
    },
  });
  p1.node.set(
    PDFName.of('Annots'),
    doc.context.obj([doc.context.register(linkDirect), doc.context.register(linkAction)]),
  );
  const srcBytes = await doc.save();
  const { sources, pages } = makeSource('linked', srcBytes, 2);

  // Keep ONLY page 0 (delete page 1)
  const { blob } = await exportSanitizedPdf(sources, [pages[0]], true);
  const outBytes = new Uint8Array(await blob.arrayBuffer());
  const outDoc = await PDFDocument.load(outBytes);

  let pageDictCount = 0;
  let leakedSecret = false;
  for (const [, obj] of outDoc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of('Type'))?.toString() === '/Page') {
      pageDictCount += 1;
    }
    if (obj instanceof PDFRawStream) {
      try {
        const decoded = Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1');
        if (decoded.includes('TOP SECRET DELETED PAGE') || decoded.includes('544F5020534543524554')) {
          leakedSecret = true;
        }
      } catch {
        // ignore non-flate streams
      }
    }
  }

  assert.equal(outDoc.getPageCount(), 1);
  assert.equal(pageDictCount, 1, `Expected 1 /Page dict in output, found ${pageDictCount}`);
  assert.equal(leakedSecret, false, 'Deleted page content stream leaked into exported PDF');
});

test('Bug #6: Embedded JPEG EXIF/COM and nested XObject PieceInfo/Metadata are stripped from PDF', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 200]);

  const jpegBytes = buildMinimalJpegWithExifAndComment();
  const img = await doc.embedJpg(jpegBytes);
  page.drawImage(img, { x: 10, y: 10, width: 50, height: 50 });

  // Attach PieceInfo and XMP Metadata onto a Form XObject referenced by the page
  const pieceData = doc.context.obj({
    Illustrator: {
      Private: PDFString.of('PRIVATE_ADOBE_APP_DATA'),
    },
  });
  const xobjXmp = doc.context.stream('<?xpacket?><xmp>SECRET_XOBJECT_XMP</xmp>', {
    Type: 'Metadata',
    Subtype: 'XML',
  });
  const formXObj = doc.context.stream('q Q', {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, 10, 10],
    PieceInfo: doc.context.register(pieceData),
    Metadata: doc.context.register(xobjXmp),
  });
  const resources = page.node.Resources();
  const xobjs = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  assert.ok(xobjs, 'Expected XObject resource dict');
  xobjs.set(PDFName.of('FmSecret'), doc.context.register(formXObj));

  const srcBytes = await doc.save();
  const { sources, pages } = makeSource('dirty', srcBytes, 1);

  const { blob } = await exportSanitizedPdf(sources, pages, true);
  const outBytes = new Uint8Array(await blob.arrayBuffer());
  const outDoc = await PDFDocument.load(outBytes);

  for (const [, obj] of outDoc.context.enumerateIndirectObjects()) {
    const dict = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null;
    if (dict) {
      assert.equal(dict.get(PDFName.of('PieceInfo')), undefined, 'PieceInfo should be stripped everywhere');
      assert.equal(dict.get(PDFName.of('Metadata')), undefined, 'Metadata should be stripped everywhere');
    }
    if (obj instanceof PDFRawStream) {
      const rawStr = Buffer.from(obj.contents).toString('latin1');
      assert.equal(rawStr.includes('TestCam'), false, 'Embedded JPEG EXIF Make leaked');
      assert.equal(rawStr.includes('SECRET JPEG COMMENT'), false, 'Embedded JPEG COM leaked');
      assert.equal(rawStr.includes('SECRET_XOBJECT_XMP'), false, 'XObject XMP Metadata leaked');
      assert.equal(rawStr.includes('PRIVATE_ADOBE_APP_DATA'), false, 'PieceInfo private data leaked');
    }
  }
  const fullLatin1 = Buffer.from(outBytes).toString('latin1');
  assert.equal(fullLatin1.includes('PRIVATE_ADOBE_APP_DATA'), false, 'PieceInfo private string leaked');
});

test('Bug #7: PDF form fields (AcroForm) are preserved on export without leaking deleted page fields', async () => {
  const doc = await PDFDocument.create();
  const p1 = doc.addPage([400, 400]);
  const p2 = doc.addPage([400, 400]);
  const form = doc.getForm();

  const tf1 = form.createTextField('user.email');
  tf1.setText('alice@example.com');
  tf1.addToPage(p1, { x: 20, y: 300, width: 150, height: 24 });

  const cb1 = form.createCheckBox('user.agree');
  cb1.check();
  cb1.addToPage(p1, { x: 20, y: 260, width: 16, height: 16 });

  // Also add a markup annotation with author (/T) on p1 to verify markup /T IS stripped while widget /T is NOT
  const markupAnnot = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Text',
    Rect: [10, 10, 30, 30],
    T: PDFString.of('SecretReviewerName'),
    Contents: PDFString.of('Note body'),
  });
  const p1Annots = p1.node.Annots();
  assert.ok(p1Annots);
  p1Annots.push(doc.context.register(markupAnnot));

  // Page 2 has a field that will be deleted
  const tf2 = form.createTextField('page2.secret');
  tf2.setText('SECRET_P2_FIELD');
  tf2.addToPage(p2, { x: 20, y: 300, width: 150, height: 24 });

  const srcBytes = await doc.save();
  const { sources, pages } = makeSource('forms', srcBytes, 2);

  const { blob } = await exportSanitizedPdf(sources, [pages[0]], true);
  const outBytes = new Uint8Array(await blob.arrayBuffer());
  const outDoc = await PDFDocument.load(outBytes);

  const outForm = outDoc.getForm();
  const fieldNames = outForm.getFields().map((f) => f.getName());
  assert.ok(fieldNames.includes('user.email'), `Expected user.email in ${JSON.stringify(fieldNames)}`);
  assert.ok(fieldNames.includes('user.agree'), `Expected user.agree in ${JSON.stringify(fieldNames)}`);
  assert.equal(outForm.getTextField('user.email').getText(), 'alice@example.com');
  assert.equal(outForm.getCheckBox('user.agree').isChecked(), true);
  assert.equal(fieldNames.includes('page2.secret'), false, 'Deleted page form field should not remain');

  // Verify markup annotation author (/T) WAS stripped
  const outLatin1 = Buffer.from(outBytes).toString('latin1');
  assert.equal(outLatin1.includes('SecretReviewerName'), false, 'Markup annot author /T should be stripped');
  assert.equal(outLatin1.includes('SECRET_P2_FIELD'), false, 'Deleted page field value should not leak');
});

test('Bug #8: Exporting multi-page PDF does not duplicate shared resources per page', async () => {
  const doc = await PDFDocument.create();
  // Create a shared 40KB incompressible XObject stream referenced by all 15 pages
  const randomPayload = new Uint8Array(40 * 1024);
  for (let i = 0; i < randomPayload.length; i += 1) {
    randomPayload[i] = (i * 1103515245 + 12345) & 0xff;
  }
  const sharedStream = doc.context.flateStream(randomPayload, {
    Type: 'XObject',
    Subtype: 'Form',
    BBox: [0, 0, 10, 10],
  });
  const sharedRef = doc.context.register(sharedStream);

  for (let i = 0; i < 15; i += 1) {
    const p = doc.addPage([200, 200]);
    p.drawText(`Page ${i + 1}`);
    const res = p.node.Resources() ?? doc.context.obj({});
    res.set(PDFName.of('XObject'), doc.context.obj({ SharedLogo: sharedRef }));
    p.node.set(PDFName.of('Resources'), res);
  }

  const srcBytes = await doc.save({ useObjectStreams: true });
  const { sources, pages } = makeSource('shared', srcBytes, 15);
  const { blob } = await exportSanitizedPdf(sources, pages, true);

  assert.ok(
    blob.size < srcBytes.byteLength * 2,
    `Exported PDF bloated: src=${srcBytes.byteLength} bytes, out=${blob.size} bytes`,
  );
});

test('Bug #9: Malformed PDF date strings and non-string Info fields do not crash metadata extraction', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  const info = doc.context.obj({
    CreationDate: PDFString.of('not-a-valid-date'),
    ModDate: PDFString.of('2025/99/99'),
    Title: PDFName.of('NonStringTitle'),
    Author: PDFString.of('Valid Author'),
  });
  doc.context.trailerInfo.Info = doc.context.register(info);
  const bytes = await doc.save();

  const reloaded = await PDFDocument.load(bytes, { updateMetadata: false });
  const meta = extractPdfMetadata(reloaded);
  assert.equal(meta.creationDate, 'not-a-valid-date');
  assert.equal(meta.modificationDate, '2025/99/99');
  assert.equal(meta.title, 'NonStringTitle');
  assert.equal(meta.author, 'Valid Author');
});

test('Bug #10: Actual blob.type determines output MIME and extension (Safari WebP -> PNG fallback)', () => {
  assert.deepEqual(resolveActualMimeAndExt('image/webp', 'image/png'), {
    mimeType: 'image/png',
    ext: 'png',
  });
  assert.deepEqual(resolveActualMimeAndExt('image/webp', 'image/webp'), {
    mimeType: 'image/webp',
    ext: 'webp',
  });
  assert.deepEqual(resolveActualMimeAndExt('image/avif', 'image/png'), {
    mimeType: 'image/png',
    ext: 'png',
  });
  assert.deepEqual(resolveActualMimeAndExt('image/jpeg', ''), {
    mimeType: 'image/jpeg',
    ext: 'jpg',
  });
});

test('Bug #12: Turkish and Unicode filenames are preserved in default output name', () => {
  assert.equal(
    getDefaultOutputBaseName('Öğrenci Şifre Kartı.pdf', 'clean'),
    'Öğrenci-Şifre-Kartı-clean',
  );
  // NFD decomposed Turkish characters (e.g. macOS filenames)
  assert.equal(
    getDefaultOutputBaseName('O\u0308g\u0306renci S\u0327ifre.png', 'redacted'),
    'Öğrenci-Şifre-redacted',
  );
  assert.equal(getDefaultOutputBaseName('日本語 ファイル.jpg', 'compressed'), '日本語-ファイル-compressed');
  assert.equal(
    sanitizeFinalFilename(getDefaultOutputBaseName('Öğrenci Şifre Kartı.pdf', 'clean'), 'pdf'),
    'Öğrenci-Şifre-Kartı-clean.pdf',
  );
});
