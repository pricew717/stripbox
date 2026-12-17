import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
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
  const rawInfo = pdfLibDoc.context.lookup(pdfLibDoc.context.trailerInfo.Info);
  const xmpSummary = extractXmpSummary(pdfLibDoc);
  const metadata: PdfMetadataInfo =
    rawInfo instanceof PDFDict
      ? {
          title: pdfLibDoc.getTitle() ?? '',
          author: pdfLibDoc.getAuthor() ?? '',
          subject: pdfLibDoc.getSubject() ?? '',
          creator: pdfLibDoc.getCreator() ?? '',
          producer: pdfLibDoc.getProducer() ?? '',
          keywords: pdfLibDoc.getKeywords() ?? '',
          creationDate: safeDateString(pdfLibDoc.getCreationDate()),
          modificationDate: safeDateString(pdfLibDoc.getModificationDate()),
          xmpMetadata: xmpSummary,
        }
      : {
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

export async function exportSanitizedPdf(
  sources: Map<string, LoadedPdfSource>,
  pages: PdfPageItem[],
  stripMetadata: boolean,
): Promise<{ blob: Blob; pageCount: number }> {
  const mergedDoc = await PDFDocument.create({ updateMetadata: false });
  const loadedCache = new Map<string, PDFDocument>();

  for (const item of pages) {
    let srcDoc = loadedCache.get(item.sourceId);
    if (!srcDoc) {
      const srcData = sources.get(item.sourceId);
      if (!srcData) continue;
      srcDoc = await PDFDocument.load(srcData.bytes, {
        ignoreEncryption: true,
        updateMetadata: false,
      });
      if (srcDoc.isEncrypted) {
        throw new EncryptedPdfError();
      }
      loadedCache.set(item.sourceId, srcDoc);
    }

    const [copiedPage] = await mergedDoc.copyPages(srcDoc, [item.pageIndex]);
    if (stripMetadata) {
      // Remove page-level XMP Metadata, private app PieceInfo, and annotation author/timestamp fields
      for (const pageMetaKey of ['Metadata', 'PieceInfo']) {
        const keyName = PDFName.of(pageMetaKey);
        const existing = copiedPage.node.get(keyName);
        copiedPage.node.delete(keyName);
        if (existing instanceof PDFRef) {
          mergedDoc.context.delete(existing);
        }
      }

      const annotsEntry = copiedPage.node.get(PDFName.of('Annots'));
      const annotsArray = annotsEntry ? mergedDoc.context.lookup(annotsEntry) : undefined;
      if (annotsArray instanceof PDFArray) {
        for (let i = 0; i < annotsArray.size(); i += 1) {
          const annot = mergedDoc.context.lookup(annotsArray.get(i));
          if (annot instanceof PDFDict) {
            for (const annotKey of ['T', 'M', 'CreationDate']) {
              const keyName = PDFName.of(annotKey);
              const val = annot.get(keyName);
              annot.delete(keyName);
              if (val instanceof PDFRef) {
                mergedDoc.context.delete(val);
              }
            }
          }
        }
      }
    }
    const currentAngle = copiedPage.getRotation().angle;
    const nextAngle = (currentAngle + item.rotationDelta) % 360;
    copiedPage.setRotation(degrees(nextAngle));
    mergedDoc.addPage(copiedPage);
  }

  if (stripMetadata) {
    // Remove XMP Metadata stream from Catalog and remove /Info dict completely (do not call setTitle/etc.)
    const catalogMeta = mergedDoc.catalog.get(PDFName.of('Metadata'));
    mergedDoc.catalog.delete(PDFName.of('Metadata'));
    if (catalogMeta instanceof PDFRef) {
      mergedDoc.context.delete(catalogMeta);
    }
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
