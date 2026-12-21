import {
  PDFArray,
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFObject,
  PDFObjectCopier,
  PDFPage,
  PDFPageLeaf,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
  degrees,
} from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { disposeCanvas } from './canvas';

// Configure local bundled worker — zero external CDN requests
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export class EncryptedPdfError extends Error {
  constructor(message = 'Encrypted or password-protected PDFs cannot be rebuilt safely.') {
    super(message);
    this.name = 'EncryptedPdfError';
  }
}

export interface PdfMetadataInfo {
  title: string;
  author: string;
  subject: string;
  creator: string;
  producer: string;
  keywords: string;
  creationDate: string;
  modificationDate: string;
  xmpMetadata: string;
}

export interface PdfPageItem {
  id: string;
  sourceId: string;
  sourceName: string;
  pageIndex: number;
  rotationDelta: number; // 0, 90, 180, 270
  thumbnailUrl: string;
  widthPt: number;
  heightPt: number;
}

export interface LoadedPdfSource {
  sourceId: string;
  fileName: string;
  fileSize: number;
  bytes: Uint8Array;
  metadata: PdfMetadataInfo;
  pages: PdfPageItem[];
}

function safeDateString(date: Date | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  return date.toISOString();
}

function readRawInfoField(pdfLibDoc: PDFDocument, rawInfo: PDFDict, key: string): string {
  try {
    const entry = rawInfo.get(PDFName.of(key));
    if (!entry) return '';
    const resolved = pdfLibDoc.context.lookup(entry);
    if (resolved instanceof PDFString || resolved instanceof PDFHexString) {
      return resolved.decodeText();
    }
    if (resolved instanceof PDFName) {
      return resolved.decodeText();
    }
    return resolved ? String(resolved) : '';
  } catch {
    return '';
  }
}

function safeReadInfoString(
  pdfLibDoc: PDFDocument,
  getter: () => string | undefined,
  rawInfo: PDFDict,
  key: string,
): string {
  try {
    return getter() ?? '';
  } catch {
    return readRawInfoField(pdfLibDoc, rawInfo, key);
  }
}

function safeReadInfoDate(
  pdfLibDoc: PDFDocument,
  getter: () => Date | undefined,
  rawInfo: PDFDict,
  key: string,
): string {
  try {
    return safeDateString(getter());
  } catch {
    return readRawInfoField(pdfLibDoc, rawInfo, key);
  }
}

function extractXmpSummary(pdfLibDoc: PDFDocument): string {
  const xmpEntry = pdfLibDoc.catalog.get(PDFName.of('Metadata'));
  if (!xmpEntry) return '';

  try {
    const resolved = pdfLibDoc.context.lookup(xmpEntry);
    let bytes: Uint8Array | null = null;
    if (resolved instanceof PDFRawStream) {
      bytes = decodePDFRawStream(resolved).decode();
    } else if (resolved && 'getContents' in resolved && typeof resolved.getContents === 'function') {
      bytes = (resolved as { getContents: () => Uint8Array }).getContents();
    }
    if (!bytes || bytes.length === 0) {
      return 'Embedded XMP /Metadata stream present';
    }
    const xml = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const compact = xml
      .replace(/<\?[\s\S]*?\?>/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!compact) {
      return `XMP packet (${bytes.length} bytes)`;
    }
    return compact.length > 160 ? `${compact.slice(0, 157)}…` : compact;
  } catch {
    return 'Embedded XMP /Metadata stream present';
  }
}

export function extractPdfMetadata(pdfLibDoc: PDFDocument): PdfMetadataInfo {
  const rawInfo = pdfLibDoc.context.lookup(pdfLibDoc.context.trailerInfo.Info);
  const xmpSummary = extractXmpSummary(pdfLibDoc);
  if (!(rawInfo instanceof PDFDict)) {
    return {
      title: '',
      author: '',
      subject: '',
      creator: '',
      producer: '',
      keywords: '',
      creationDate: '',
      modificationDate: '',
      xmpMetadata: xmpSummary,
    };
  }
  return {
    title: safeReadInfoString(pdfLibDoc, () => pdfLibDoc.getTitle(), rawInfo, 'Title'),
    author: safeReadInfoString(pdfLibDoc, () => pdfLibDoc.getAuthor(), rawInfo, 'Author'),
    subject: safeReadInfoString(pdfLibDoc, () => pdfLibDoc.getSubject(), rawInfo, 'Subject'),
    creator: safeReadInfoString(pdfLibDoc, () => pdfLibDoc.getCreator(), rawInfo, 'Creator'),
    producer: safeReadInfoString(pdfLibDoc, () => pdfLibDoc.getProducer(), rawInfo, 'Producer'),
    keywords: safeReadInfoString(pdfLibDoc, () => pdfLibDoc.getKeywords(), rawInfo, 'Keywords'),
    creationDate: safeReadInfoDate(
      pdfLibDoc,
      () => pdfLibDoc.getCreationDate(),
      rawInfo,
      'CreationDate',
    ),
    modificationDate: safeReadInfoDate(
      pdfLibDoc,
      () => pdfLibDoc.getModificationDate(),
      rawInfo,
      'ModDate',
    ),
    xmpMetadata: xmpSummary,
  };
}

export async function loadPdfFile(file: File): Promise<LoadedPdfSource> {
  const sourceId = `${file.name}-${file.size}-${crypto.randomUUID()}`;
  const rawBuffer = await file.arrayBuffer();
  const cleanBytes = new Uint8Array(rawBuffer);

  // Extract metadata via pdf-lib without auto-populating Producer/Creator/Dates
  const pdfLibDoc = await PDFDocument.load(cleanBytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });
  if (pdfLibDoc.isEncrypted) {
    throw new EncryptedPdfError();
  }
  const metadata = extractPdfMetadata(pdfLibDoc);

  // Pass a detached-safe slice to pdfjs-dist worker
  const loadingTask = pdfjsLib.getDocument({ data: cleanBytes.slice() });
  const pdfProxy = await loadingTask.promise;

  const pages: PdfPageItem[] = [];
  try {
    for (let pageNum = 1; pageNum <= pdfProxy.numPages; pageNum += 1) {
      const page = await pdfProxy.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetThumbWidth = 240;
      const scale = Math.min(1.5, Math.max(0.25, targetThumbWidth / Math.max(1, baseViewport.width)));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        disposeCanvas(canvas);
        throw new Error('Unable to create 2D context for PDF thumbnail.');
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport }).promise;

      const thumbBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (res) => (res ? resolve(res) : reject(new Error('Failed to encode PDF thumbnail.'))),
          'image/jpeg',
          0.82,
        );
      });
      disposeCanvas(canvas);
      page.cleanup();

      pages.push({
        id: `${sourceId}-p${pageNum - 1}`,
        sourceId,
        sourceName: file.name,
        pageIndex: pageNum - 1,
        rotationDelta: 0,
        thumbnailUrl: URL.createObjectURL(thumbBlob),
        widthPt: Math.round(baseViewport.width),
        heightPt: Math.round(baseViewport.height),
      });
    }
  } catch (err) {
    for (const p of pages) {
      URL.revokeObjectURL(p.thumbnailUrl);
    }
    throw err;
  } finally {
    await pdfProxy.destroy();
  }

  return {
    sourceId,
    fileName: file.name,
    fileSize: file.size,
    bytes: cleanBytes,
    metadata,
    pages,
  };
}

// --- JPEG Metadata Segment Stripper for Embedded /DCTDecode Streams ---

function isIccProfileApp2(bytes: Uint8Array, payloadStart: number, payloadLen: number): boolean {
  const sig = 'ICC_PROFILE\0';
  if (payloadLen < sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[payloadStart + i] !== sig.charCodeAt(i)) return false;
  }
  return true;
}

/**
 * Strips EXIF/GPS/XMP (APP1), IPTC/Photoshop (APP13), comments (COM), and non-ICC APP markers
 * from a raw JPEG byte stream while preserving image frames, tables, JFIF (APP0), ICC (APP2),
 * and Adobe color transform (APP14) needed for accurate decoding.
 */
export function stripJpegMetadataSegments(jpegBytes: Uint8Array): Uint8Array {
  if (jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return jpegBytes;
  }

  const kept: Uint8Array[] = [jpegBytes.subarray(0, 2)];
  let offset = 2;
  let modified = false;

  while (offset < jpegBytes.length) {
    if (jpegBytes[offset] !== 0xff) {
      // Unexpected non-marker data: preserve remainder as-is
      kept.push(jpegBytes.subarray(offset));
      break;
    }

    let markerOffset = offset + 1;
    while (markerOffset < jpegBytes.length && jpegBytes[markerOffset] === 0xff) {
      markerOffset += 1;
    }
    if (markerOffset >= jpegBytes.length) {
      kept.push(jpegBytes.subarray(offset));
      break;
    }

    const marker = jpegBytes[markerOffset];

    // SOS (0xDA) or EOI (0xD9): keep the entire remainder verbatim
    if (marker === 0xda || marker === 0xd9) {
      kept.push(jpegBytes.subarray(offset));
      break;
    }

    // Standalone markers without length (RST0-RST7, TEM, SOI)
    if ((marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) {
      kept.push(jpegBytes.subarray(offset, markerOffset + 1));
      offset = markerOffset + 1;
      continue;
    }

    if (markerOffset + 2 >= jpegBytes.length) {
      kept.push(jpegBytes.subarray(offset));
      break;
    }

    const segLen = (jpegBytes[markerOffset + 1] << 8) | jpegBytes[markerOffset + 2];
    const segEnd = markerOffset + 1 + segLen;
    if (segLen < 2 || segEnd > jpegBytes.length) {
      kept.push(jpegBytes.subarray(offset));
      break;
    }

    const isAppMarker = marker >= 0xe0 && marker <= 0xef;
    let shouldDrop = false;
    if (marker === 0xfe) {
      // COM comment
      shouldDrop = true;
    } else if (isAppMarker) {
      if (marker === 0xe0 || marker === 0xee) {
        // Keep APP0 (JFIF) and APP14 (Adobe CMYK/YCCK transform)
        shouldDrop = false;
      } else if (marker === 0xe2) {
        // Keep APP2 only if ICC_PROFILE
        shouldDrop = !isIccProfileApp2(jpegBytes, markerOffset + 3, segLen - 2);
      } else {
        // Drop APP1 (EXIF/GPS/XMP), APP13 (IPTC/Photoshop), and other metadata APPn segments
        shouldDrop = true;
      }
    }

    if (shouldDrop) {
      modified = true;
    } else {
      kept.push(jpegBytes.subarray(offset, segEnd));
    }
    offset = segEnd;
  }

  if (!modified) return jpegBytes;

  let totalLen = 0;
  for (const chunk of kept) totalLen += chunk.byteLength;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of kept) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

function getStreamFilterNames(context: PDFContext, dict: PDFDict): string[] {
  const filterEntry = dict.get(PDFName.of('Filter'));
  if (!filterEntry) return [];
  const resolved = context.lookup(filterEntry);
  if (resolved instanceof PDFName) {
    return [resolved.decodeText()];
  }
  if (resolved instanceof PDFArray) {
    const names: string[] = [];
    for (let i = 0; i < resolved.size(); i += 1) {
      const item = context.lookup(resolved.get(i));
      if (item instanceof PDFName) {
        names.push(item.decodeText());
      }
    }
    return names;
  }
  return [];
}

function stripEmbeddedJpegMetadataInContext(context: PDFContext): void {
  for (const [ref, obj] of context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const filters = getStreamFilterNames(context, obj.dict);
    if (filters.length === 0) continue;

    if (filters.length === 1 && filters[0] === 'DCTDecode') {
      const cleaned = stripJpegMetadataSegments(obj.contents);
      if (cleaned !== obj.contents) {
        const nextDict = obj.dict.clone(context);
        nextDict.set(PDFName.of('Length'), PDFNumber.of(cleaned.byteLength));
        context.assign(ref, PDFRawStream.of(nextDict, cleaned));
      }
    } else if (
      filters.length === 2 &&
      filters[0] === 'FlateDecode' &&
      filters[1] === 'DCTDecode'
    ) {
      try {
        const inflated = decodePDFRawStream(obj).decode();
        const cleaned = stripJpegMetadataSegments(inflated);
        if (cleaned !== inflated) {
          const nextDict = obj.dict.clone(context);
          nextDict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
          nextDict.set(PDFName.of('Length'), PDFNumber.of(cleaned.byteLength));
          nextDict.delete(PDFName.of('DecodeParms'));
          context.assign(ref, PDFRawStream.of(nextDict, cleaned));
        }
      } catch {
        // Leave intact if stream cannot be decoded
      }
    }
  }
}

// --- Deep Metadata & Reference Sanitization Helpers ---

const STRIP_DICT_META_KEYS = ['Metadata', 'PieceInfo', 'LastModified'] as const;

function stripMetadataKeysFromObject(
  context: PDFContext,
  obj: PDFObject,
  refsToDelete: Set<PDFRef>,
  visited: Set<PDFObject>,
): void {
  if (visited.has(obj)) return;
  visited.add(obj);

  const dict = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null;
  if (dict) {
    for (const metaKey of STRIP_DICT_META_KEYS) {
      const name = PDFName.of(metaKey);
      const val = dict.get(name);
      if (val) {
        dict.delete(name);
        if (val instanceof PDFRef) {
          refsToDelete.add(val);
        }
      }
    }
    for (const [, val] of dict.entries()) {
      if (val instanceof PDFDict || val instanceof PDFArray || val instanceof PDFStream) {
        stripMetadataKeysFromObject(context, val, refsToDelete, visited);
      }
    }
  } else if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i += 1) {
      const item = obj.get(i);
      if (item instanceof PDFDict || item instanceof PDFArray || item instanceof PDFStream) {
        stripMetadataKeysFromObject(context, item, refsToDelete, visited);
      }
    }
  }
}

function stripMetadataKeysInContext(context: PDFContext): void {
  const refsToDelete = new Set<PDFRef>();
  const visited = new Set<PDFObject>();
  for (const [, obj] of context.enumerateIndirectObjects()) {
    stripMetadataKeysFromObject(context, obj, refsToDelete, visited);
  }
  for (const ref of refsToDelete) {
    context.delete(ref);
  }
}

function referencesForbiddenRef(
  context: PDFContext,
  obj: PDFObject | undefined,
  forbiddenRefs: Set<PDFRef>,
  depth = 0,
): boolean {
  if (!obj || depth > 8) return false;
  if (obj instanceof PDFRef) {
    if (forbiddenRefs.has(obj)) return true;
    const resolved = context.lookup(obj);
    return referencesForbiddenRef(context, resolved, forbiddenRefs, depth + 1);
  }
  if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i += 1) {
      if (referencesForbiddenRef(context, obj.get(i), forbiddenRefs, depth + 1)) {
        return true;
      }
    }
    return false;
  }
  if (obj instanceof PDFDict) {
    for (const key of ['Dest', 'D', 'Next', 'P', 'Pg']) {
      const v = obj.get(PDFName.of(key));
      if (v && referencesForbiddenRef(context, v, forbiddenRefs, depth + 1)) {
        return true;
      }
    }
    const action = obj.get(PDFName.of('A'));
    if (action && referencesForbiddenRef(context, action, forbiddenRefs, depth + 1)) {
      return true;
    }
  }
  return false;
}

function stripForbiddenRefsDeep(
  context: PDFContext,
  obj: PDFObject,
  forbiddenRefs: Set<PDFRef>,
  visited: Set<PDFObject>,
  isPageRoot = false,
): void {
  if (obj instanceof PDFRef) {
    if (forbiddenRefs.has(obj) || visited.has(obj)) return;
    visited.add(obj);
    const resolved = context.lookup(obj);
    if (resolved) {
      stripForbiddenRefsDeep(context, resolved, forbiddenRefs, visited, false);
    }
    return;
  }

  if (visited.has(obj)) return;
  visited.add(obj);

  const dict = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null;
  if (dict) {
    const keysToDelete: PDFName[] = [];
    for (const [key, val] of dict.entries()) {
      const keyText = key.decodeText();
      // Keep page's /Parent (PDFObjectCopier.copyPDFPage strips it safely)
      if (isPageRoot && keyText === 'Parent') continue;

      if (val instanceof PDFRef && forbiddenRefs.has(val)) {
        keysToDelete.push(key);
        continue;
      }
      if (
        (keyText === 'Dest' || keyText === 'D' || keyText === 'A') &&
        referencesForbiddenRef(context, val, forbiddenRefs)
      ) {
        keysToDelete.push(key);
        continue;
      }
      if (
        val instanceof PDFRef ||
        val instanceof PDFDict ||
        val instanceof PDFArray ||
        val instanceof PDFStream
      ) {
        stripForbiddenRefsDeep(context, val, forbiddenRefs, visited, false);
      }
    }
    for (const k of keysToDelete) {
      dict.delete(k);
    }
    return;
  }

  if (obj instanceof PDFArray) {
    for (let i = obj.size() - 1; i >= 0; i -= 1) {
      const item = obj.get(i);
      if (item instanceof PDFRef && forbiddenRefs.has(item)) {
        obj.remove(i);
        continue;
      }
      if (
        item instanceof PDFRef ||
        item instanceof PDFDict ||
        item instanceof PDFArray ||
        item instanceof PDFStream
      ) {
        stripForbiddenRefsDeep(context, item, forbiddenRefs, visited, false);
      }
    }
  }
}

function collectPagesTreeRefs(srcDoc: PDFDocument): Set<PDFRef> {
  const treeRefs = new Set<PDFRef>();
  for (const [ref, obj] of srcDoc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict) {
      const type = obj.get(PDFName.of('Type'));
      if (type instanceof PDFName && type.decodeText() === 'Pages') {
        treeRefs.add(ref);
      }
    }
  }
  return treeRefs;
}

function pruneSourceBeforeCopy(
  srcDoc: PDFDocument,
  keptIndices: Set<number>,
  stripMetadata: boolean,
): { keptRootFieldRefs: PDFRef[]; srcAcroForm: PDFDict | null } {
  const srcPages = srcDoc.getPages();
  const keptPageRefs = new Set<PDFRef>();
  const deletedPageRefs = new Set<PDFRef>();

  for (let i = 0; i < srcPages.length; i += 1) {
    if (keptIndices.has(i)) {
      keptPageRefs.add(srcPages[i].ref);
    } else {
      deletedPageRefs.add(srcPages[i].ref);
    }
  }

  const pagesTreeRefs = collectPagesTreeRefs(srcDoc);
  const forbiddenRefs = new Set<PDFRef>([...deletedPageRefs, ...pagesTreeRefs]);

  // 1. Strip /Metadata, /PieceInfo, /LastModified in source BEFORE copying so nested private app data is never copied
  if (stripMetadata) {
    stripMetadataKeysInContext(srcDoc.context);
  }

  // 2. Collect widget annotations belonging to kept pages and prune AcroForm field trees
  const keptWidgetRefs = new Set<PDFRef>();
  for (const idx of keptIndices) {
    const page = srcPages[idx];
    if (!page) continue;

    // Remove dead links pointing to deleted pages and collect kept widgets
    const annotsEntry = page.node.get(PDFName.of('Annots'));
    const annotsArray = annotsEntry ? srcDoc.context.lookup(annotsEntry) : undefined;
    if (annotsArray instanceof PDFArray) {
      for (let i = annotsArray.size() - 1; i >= 0; i -= 1) {
        const annotRefOrDict = annotsArray.get(i);
        const annotDict = srcDoc.context.lookup(annotRefOrDict);
        if (!(annotDict instanceof PDFDict)) continue;

        const subtype = annotDict.get(PDFName.of('Subtype'));
        const subtypeName = subtype instanceof PDFName ? subtype.decodeText() : '';

        if (subtypeName === 'Widget' && annotRefOrDict instanceof PDFRef) {
          keptWidgetRefs.add(annotRefOrDict);
        } else if (
          deletedPageRefs.size > 0 &&
          subtypeName === 'Link' &&
          (referencesForbiddenRef(srcDoc.context, annotDict.get(PDFName.of('Dest')), forbiddenRefs) ||
            referencesForbiddenRef(srcDoc.context, annotDict.get(PDFName.of('A')), forbiddenRefs))
        ) {
          annotsArray.remove(i);
        }
      }
    }

    // Remove article beads and StructParents when pages are dropped (prevents pulling deleted pages)
    if (deletedPageRefs.size > 0) {
      if (referencesForbiddenRef(srcDoc.context, page.node.get(PDFName.of('B')), forbiddenRefs)) {
        page.node.delete(PDFName.of('B'));
      }
      page.node.delete(PDFName.of('StructParents'));
    }
  }

  // 3. Determine which AcroForm root fields remain valid for the kept pages
  const acroFormEntry = srcDoc.catalog.get(PDFName.of('AcroForm'));
  const acroFormResolved = acroFormEntry ? srcDoc.context.lookup(acroFormEntry) : undefined;
  const srcAcroForm = acroFormResolved instanceof PDFDict ? acroFormResolved : null;
  const keptRootFieldRefs: PDFRef[] = [];

  if (srcAcroForm) {
    const keptFieldRefs = new Set<PDFRef>(keptWidgetRefs);

    // Walk up /Parent from every kept widget to mark ancestor field nodes as kept
    for (const widgetRef of keptWidgetRefs) {
      let currentRef: PDFRef | undefined = widgetRef;
      let guard = 0;
      while (currentRef && guard < 32) {
        guard += 1;
        const dict: PDFObject | undefined = srcDoc.context.lookup(currentRef);
        if (!(dict instanceof PDFDict)) break;
        const parent: PDFObject | undefined = dict.get(PDFName.of('Parent'));
        if (parent instanceof PDFRef) {
          keptFieldRefs.add(parent);
          currentRef = parent;
        } else {
          break;
        }
      }
    }

    // Prune /Kids arrays on kept field nodes so widgets belonging to deleted pages are severed
    for (const fieldRef of keptFieldRefs) {
      const dict = srcDoc.context.lookup(fieldRef);
      if (!(dict instanceof PDFDict)) continue;
      const kidsEntry = dict.get(PDFName.of('Kids'));
      const kidsArray = kidsEntry ? srcDoc.context.lookup(kidsEntry) : undefined;
      if (kidsArray instanceof PDFArray) {
        for (let i = kidsArray.size() - 1; i >= 0; i -= 1) {
          const kid = kidsArray.get(i);
          if (kid instanceof PDFRef && !keptFieldRefs.has(kid)) {
            kidsArray.remove(i);
          }
        }
      }
    }

    const fieldsEntry = srcAcroForm.get(PDFName.of('Fields'));
    const fieldsArray = fieldsEntry ? srcDoc.context.lookup(fieldsEntry) : undefined;
    if (fieldsArray instanceof PDFArray) {
      for (let i = 0; i < fieldsArray.size(); i += 1) {
        const fRef = fieldsArray.get(i);
        if (fRef instanceof PDFRef && keptFieldRefs.has(fRef)) {
          keptRootFieldRefs.push(fRef);
        }
      }
    }
  }

  // 4. Deep reachability sweep from kept pages & kept fields to sever any residual ref to forbiddenRefs
  if (forbiddenRefs.size > 0) {
    const visited = new Set<PDFObject>();
    for (const idx of keptIndices) {
      const page = srcPages[idx];
      if (!page) continue;
      stripForbiddenRefsDeep(srcDoc.context, page.node, forbiddenRefs, visited, true);
    }
    for (const rootRef of keptRootFieldRefs) {
      stripForbiddenRefsDeep(srcDoc.context, rootRef, forbiddenRefs, visited, false);
    }
  }

  return { keptRootFieldRefs, srcAcroForm };
}

function stripAnnotationMetadataOnPage(context: PDFContext, pageNode: PDFPageLeaf): void {
  const annotsEntry = pageNode.get(PDFName.of('Annots'));
  const annotsArray = annotsEntry ? context.lookup(annotsEntry) : undefined;
  if (!(annotsArray instanceof PDFArray)) return;

  const cleanAnnotDict = (annot: PDFDict) => {
    const subtype = annot.get(PDFName.of('Subtype'));
    const isWidget = subtype instanceof PDFName && subtype.decodeText() === 'Widget';
    // Never strip /T from Widget annotations: /T is the form field name, not an author field!
    const keysToStrip = isWidget ? ['M', 'CreationDate'] : ['T', 'M', 'CreationDate'];
    for (const annotKey of keysToStrip) {
      const keyName = PDFName.of(annotKey);
      const val = annot.get(keyName);
      annot.delete(keyName);
      if (val instanceof PDFRef) {
        context.delete(val);
      }
    }
  };

  for (let i = 0; i < annotsArray.size(); i += 1) {
    const annot = context.lookup(annotsArray.get(i));
    if (annot instanceof PDFDict) {
      cleanAnnotDict(annot);
      const popup = annot.get(PDFName.of('Popup'));
      const popupDict = popup ? context.lookup(popup) : undefined;
      if (popupDict instanceof PDFDict) {
        cleanAnnotDict(popupDict);
      }
    }
  }
}

function mergeAcroFormIntoTarget(
  mergedDoc: PDFDocument,
  copier: PDFObjectCopier,
  srcAcroForm: PDFDict,
  keptRootFieldRefs: PDFRef[],
  existingRootNames: Set<string>,
  sourceOrderIndex: number,
): void {
  if (keptRootFieldRefs.length === 0) return;

  let targetAcroForm = mergedDoc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (!targetAcroForm) {
    const newAcroForm = mergedDoc.context.obj({
      Fields: [],
    });
    const acroRef = mergedDoc.context.register(newAcroForm);
    mergedDoc.catalog.set(PDFName.of('AcroForm'), acroRef);
    targetAcroForm = newAcroForm;
  }

  let targetFields = targetAcroForm.lookupMaybe(PDFName.of('Fields'), PDFArray);
  if (!targetFields) {
    targetFields = mergedDoc.context.obj([]);
    targetAcroForm.set(PDFName.of('Fields'), targetFields);
  }

  for (const rootRef of keptRootFieldRefs) {
    const copiedRef = copier.copy(rootRef);
    const copiedDict = mergedDoc.context.lookup(copiedRef);
    if (copiedDict instanceof PDFDict) {
      const tEntry = copiedDict.get(PDFName.of('T'));
      const resolvedT = tEntry ? mergedDoc.context.lookup(tEntry) : undefined;
      if (resolvedT instanceof PDFString || resolvedT instanceof PDFHexString) {
        const name = resolvedT.decodeText();
        if (existingRootNames.has(name)) {
          let candidate = `${name}_${sourceOrderIndex + 1}`;
          let n = 2;
          while (existingRootNames.has(candidate)) {
            candidate = `${name}_${sourceOrderIndex + 1}_${n}`;
            n += 1;
          }
          copiedDict.set(PDFName.of('T'), PDFHexString.fromText(candidate));
          existingRootNames.add(candidate);
        } else {
          existingRootNames.add(name);
        }
      }
    }
    targetFields.push(copiedRef);
  }

  // Copy/merge AcroForm /DR (Default Resources — fonts, etc.)
  const srcDrEntry = srcAcroForm.get(PDFName.of('DR'));
  if (srcDrEntry) {
    const copiedDr = copier.copy(srcDrEntry);
    const copiedDrDict = mergedDoc.context.lookup(copiedDr);
    const existingDr = targetAcroForm.lookupMaybe(PDFName.of('DR'), PDFDict);
    if (!existingDr) {
      targetAcroForm.set(PDFName.of('DR'), copiedDr);
    } else if (copiedDrDict instanceof PDFDict) {
      for (const [resCategory, resVal] of copiedDrDict.entries()) {
        const srcSub = mergedDoc.context.lookup(resVal);
        const dstSub = existingDr.lookupMaybe(resCategory, PDFDict);
        if (!dstSub) {
          existingDr.set(resCategory, resVal);
        } else if (srcSub instanceof PDFDict) {
          for (const [k, v] of srcSub.entries()) {
            if (!dstSub.get(k)) {
              dstSub.set(k, v);
            }
          }
        }
      }
    }
  }

  // Copy default appearance / NeedAppearances / Quadding if not yet set on target
  for (const keyName of ['DA', 'NeedAppearances', 'Q', 'SigFlags'] as const) {
    const name = PDFName.of(keyName);
    if (!targetAcroForm.get(name)) {
      const srcVal = srcAcroForm.get(name);
      if (srcVal) {
        targetAcroForm.set(name, copier.copy(srcVal));
      }
    }
  }
}

export async function exportSanitizedPdf(
  sources: Map<string, LoadedPdfSource>,
  pages: PdfPageItem[],
  stripMetadata: boolean,
): Promise<{ blob: Blob; pageCount: number }> {
  const mergedDoc = await PDFDocument.create({ updateMetadata: false });

  // Group requested page indices by sourceId so each source uses a single PDFObjectCopier
  const indicesBySource = new Map<string, number[]>();
  for (const item of pages) {
    if (!sources.has(item.sourceId)) continue;
    let list = indicesBySource.get(item.sourceId);
    if (!list) {
      list = [];
      indicesBySource.set(item.sourceId, list);
    }
    list.push(item.pageIndex);
  }

  // Map from `${sourceId}:${pageIndex}` -> queue of copied PDFPages (supports duplicates safely too)
  const copiedPageQueues = new Map<string, PDFPage[]>();
  const existingRootFieldNames = new Set<string>();
  let sourceOrderIndex = 0;

  for (const [sourceId, requestedIndices] of indicesBySource.entries()) {
    const srcData = sources.get(sourceId);
    if (!srcData) continue;

    const srcDoc = await PDFDocument.load(srcData.bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    if (srcDoc.isEncrypted) {
      throw new EncryptedPdfError();
    }
    await srcDoc.flush();

    const uniqueIndices = Array.from(new Set(requestedIndices));
    const keptIndexSet = new Set(uniqueIndices);
    const { keptRootFieldRefs, srcAcroForm } = pruneSourceBeforeCopy(
      srcDoc,
      keptIndexSet,
      stripMetadata,
    );

    const copier = PDFObjectCopier.for(srcDoc.context, mergedDoc.context);
    const srcPages = srcDoc.getPages();

    // Copy each unique page once using its PDFRef so internal links & widget /P refs share the exact page ref
    for (const pageIdx of uniqueIndices) {
      const srcPage = srcPages[pageIdx];
      if (!srcPage) continue;
      const copiedRef = copier.copy(srcPage.ref);
      const copiedNode = mergedDoc.context.lookup(copiedRef);
      if (!(copiedNode instanceof PDFPageLeaf)) continue;
      const pdfPage = PDFPage.of(copiedNode, copiedRef, mergedDoc);
      const key = `${sourceId}:${pageIdx}`;
      copiedPageQueues.set(key, [pdfPage]);
    }

    // Handle any duplicate occurrences of the same page index by cloning separately
    const counts = new Map<number, number>();
    for (const pageIdx of requestedIndices) {
      const seen = counts.get(pageIdx) ?? 0;
      counts.set(pageIdx, seen + 1);
      if (seen >= 1) {
        const srcPage = srcPages[pageIdx];
        if (!srcPage) continue;
        const clonedNode = copier.copy(srcPage.node);
        const ref = mergedDoc.context.register(clonedNode);
        const dupPage = PDFPage.of(clonedNode, ref, mergedDoc);
        const key = `${sourceId}:${pageIdx}`;
        copiedPageQueues.get(key)?.push(dupPage);
      }
    }

    if (srcAcroForm && keptRootFieldRefs.length > 0) {
      mergeAcroFormIntoTarget(
        mergedDoc,
        copier,
        srcAcroForm,
        keptRootFieldRefs,
        existingRootFieldNames,
        sourceOrderIndex,
      );
    }

    sourceOrderIndex += 1;
  }

  // Add copied pages in the exact user-selected order and apply rotations
  for (const item of pages) {
    const key = `${item.sourceId}:${item.pageIndex}`;
    const queue = copiedPageQueues.get(key);
    const copiedPage = queue?.shift();
    if (!copiedPage) continue;

    if (stripMetadata) {
      stripAnnotationMetadataOnPage(mergedDoc.context, copiedPage.node);
    }

    const currentAngle = copiedPage.getRotation().angle;
    const nextAngle = (currentAngle + item.rotationDelta) % 360;
    copiedPage.setRotation(degrees(nextAngle));
    mergedDoc.addPage(copiedPage);
  }

  if (stripMetadata) {
    // Defense-in-depth: strip /Metadata, /PieceInfo, /LastModified across entire output context
    stripMetadataKeysInContext(mergedDoc.context);
    // Strip EXIF/GPS/XMP/IPTC/COM segments from embedded JPEG streams (/DCTDecode)
    stripEmbeddedJpegMetadataInContext(mergedDoc.context);

    // Remove /Info dict completely (do not call setTitle/etc.)
    const infoRef = mergedDoc.context.trailerInfo.Info;
    if (infoRef) {
      const infoDict = mergedDoc.context.lookup(infoRef);
      if (infoDict instanceof PDFDict) {
        for (const key of [
          'Title',
          'Author',
          'Subject',
          'Creator',
          'Producer',
          'Keywords',
          'CreationDate',
          'ModDate',
        ]) {
          infoDict.delete(PDFName.of(key));
        }
      }
      if (infoRef instanceof PDFRef) {
        mergedDoc.context.delete(infoRef);
      }
      delete mergedDoc.context.trailerInfo.Info;
    }
  } else {
    const firstSource = Array.from(sources.values())[0];
    if (firstSource) {
      if (firstSource.metadata.title) mergedDoc.setTitle(firstSource.metadata.title);
      if (firstSource.metadata.author) mergedDoc.setAuthor(firstSource.metadata.author);
      if (firstSource.metadata.subject) mergedDoc.setSubject(firstSource.metadata.subject);
      if (firstSource.metadata.creator) mergedDoc.setCreator(firstSource.metadata.creator);
      if (firstSource.metadata.producer) mergedDoc.setProducer(firstSource.metadata.producer);
    }
  }

  const outBytes = await mergedDoc.save({ useObjectStreams: true });
  const ab = new ArrayBuffer(outBytes.byteLength);
  new Uint8Array(ab).set(outBytes);
  return {
    blob: new Blob([ab], { type: 'application/pdf' }),
    pageCount: mergedDoc.getPageCount(),
  };
}
