import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Download,
  Eye,
  EyeOff,
  FilePlus,
  RotateCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Dropzone } from '../components/Dropzone';
import { FilenameInput } from '../components/FilenameInput';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';
import {
  downloadBlob,
  formatBytes,
  getDefaultOutputBaseName,
  sanitizeFinalFilename,
} from '../utils/format';
import {
  exportSanitizedPdf,
  loadPdfFile,
  type LoadedPdfSource,
  type PdfMetadataInfo,
  type PdfPageItem,
} from '../utils/pdf';

const METADATA_KEYS: (keyof PdfMetadataInfo)[] = [
  'title',
  'author',
  'subject',
  'creator',
  'producer',
  'keywords',
  'creationDate',
  'modificationDate',
  'xmpMetadata',
];

export const PdfTool: React.FC = () => {
  const t = useLocale();
  const { consumePendingFile, showToast } = useWorkbench();

  const [sources, setSources] = useState<Map<string, LoadedPdfSource>>(() => new Map());
  const [pages, setPages] = useState<PdfPageItem[]>([]);
  const [stripMetadata, setStripMetadata] = useState<boolean>(true);
  const [metadataWipedInPreview, setMetadataWipedInPreview] = useState<boolean>(false);
  const [revealValues, setRevealValues] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [outputName, setOutputName] = useState<string>('');

  const addInputRef = useRef<HTMLInputElement | null>(null);
  const pagesRef = useRef<PdfPageItem[]>([]);
  pagesRef.current = pages;
  const userEditedNameRef = useRef<boolean>(false);

  const stripId = useId();

  useEffect(() => {
    return () => {
      for (const p of pagesRef.current) {
        URL.revokeObjectURL(p.thumbnailUrl);
      }
    };
  }, []);

  useEffect(() => {
    if (userEditedNameRef.current) return;
    if (sources.size === 0) {
      setOutputName('');
    } else if (sources.size === 1) {
      const only = Array.from(sources.values())[0];
      if (only) setOutputName(getDefaultOutputBaseName(only.fileName, 'clean'));
    } else {
      setOutputName('merged-clean');
    }
  }, [sources]);

  const ingestPdfs = useCallback(
    async (files: File[]) => {
      const pdfs = files.filter(
        (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
      );
      if (pdfs.length === 0) {
        showToast(t.common.errorUnsupportedFile, 'error');
        return;
      }

      setBusy(true);
      setMetadataWipedInPreview(false);
      setRevealValues(false);
      try {
        const loadedList: LoadedPdfSource[] = [];
        for (const f of pdfs) {
          const loaded = await loadPdfFile(f);
          loadedList.push(loaded);
        }

        setSources((prev) => {
          const next = new Map(prev);
          for (const item of loadedList) {
            next.set(item.sourceId, item);
          }
          return next;
        });

        setPages((prev) => [...prev, ...loadedList.flatMap((item) => item.pages)]);
      } catch {
        showToast(t.common.errorLoadPdf, 'error');
      } finally {
        setBusy(false);
      }
    },
    [showToast, t.common.errorLoadPdf, t.common.errorUnsupportedFile],
  );

  useEffect(() => {
    const queued = consumePendingFile('/pdf');
    if (queued) {
      void ingestPdfs([queued]);
    }
  }, [consumePendingFile, ingestPdfs]);

  const movePage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const rotatePage = (index: number) => {
    setPages((prev) =>
      prev.map((item, idx) =>
        idx === index ? { ...item, rotationDelta: (item.rotationDelta + 90) % 360 } : item,
      ),
    );
  };

  const deletePage = (index: number) => {
    setPages((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.thumbnailUrl);
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const handleClearAll = () => {
    for (const p of pages) {
      URL.revokeObjectURL(p.thumbnailUrl);
    }
    setPages([]);
    setSources(new Map());
    setMetadataWipedInPreview(false);
    setRevealValues(false);
    userEditedNameRef.current = false;
    setOutputName('');
  };

  const aggregatedMetadata = useMemo(() => {
    const result: Record<keyof PdfMetadataInfo, string[]> = {
      title: [],
      author: [],
      subject: [],
      creator: [],
      producer: [],
      keywords: [],
      creationDate: [],
      modificationDate: [],
      xmpMetadata: [],
    };
    if (metadataWipedInPreview) return result;

    for (const src of sources.values()) {
      for (const key of METADATA_KEYS) {
        const val = src.metadata[key];
        if (val && !result[key].includes(val)) {
          result[key].push(val);
        }
      }
    }
    return result;
  }, [sources, metadataWipedInPreview]);

  const populatedFieldCount = useMemo(
    () => METADATA_KEYS.filter((k) => aggregatedMetadata[k].length > 0).length,
    [aggregatedMetadata],
  );

  const handleExport = async () => {
    if (pages.length === 0) return;
    setBusy(true);
    try {
      const { blob } = await exportSanitizedPdf(sources, pages, stripMetadata);
      downloadBlob(blob, sanitizeFinalFilename(outputName, 'pdf', 'merged-clean'));
      if (stripMetadata) {
        setMetadataWipedInPreview(true);
      }
      showToast(t.pdf.exportedMessage, 'success');
    } catch {
      showToast(t.common.errorLoadPdf, 'error');
    } finally {
      setBusy(false);
    }
  };

  const totalSourceBytes = useMemo(() => {
    let sum = 0;
    for (const src of sources.values()) sum += src.fileSize;
    return sum;
  }, [sources]);

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-3 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <h1 id="main-heading" tabIndex={-1} className="font-sans text-lg font-bold tracking-tight text-ink">
          {t.pdf.heading}
        </h1>
        {pages.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={addInputRef}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="visually-hidden"
              onChange={(e) => {
                if (e.target.files) void ingestPdfs(Array.from(e.target.files));
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => addInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 border border-hairline-strong bg-surface px-3 py-1.5 font-mono text-xs text-ink hover:border-ink"
            >
              <FilePlus className="h-3.5 w-3.5 text-signal" aria-hidden="true" />
              {t.pdf.addMore}
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex items-center gap-1.5 border border-hairline-strong bg-surface px-3 py-1.5 font-mono text-xs text-ink-muted hover:text-ink"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t.pdf.clearAll}
            </button>
          </div>
        )}
      </div>

      {pages.length === 0 ? (
        <Dropzone
          accept="application/pdf,.pdf"
          multiple
          label={t.common.dropPdfs}
          sublabel={t.common.supportedPdfs}
          onFiles={(files) => void ingestPdfs(files)}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 min-[860px]:grid-cols-[1fr_340px] min-[860px]:items-start">
          {/* Page Thumbnail Grid */}
          <div className="flex flex-col border border-hairline bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface-raised px-4 py-2.5 font-mono text-xs">
              <span className="text-ink">
                {pages.length} {t.pdf.pagesLabel} · {sources.size} {t.pdf.filesLabel}
              </span>
              <span className="text-ink-muted">{formatBytes(totalSourceBytes)}</span>
            </div>

            <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 xl:grid-cols-4">
              {pages.map((page, index) => (
                <div
                  key={page.id}
                  draggable
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex === null || dragIndex === index) return;
                    setPages((prev) => {
                      const next = [...prev];
                      const [moved] = next.splice(dragIndex, 1);
                      next.splice(index, 0, moved);
                      return next;
                    });
                    setDragIndex(null);
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  className={[
                    'flex flex-col justify-between border bg-canvas p-2 transition-colors',
                    dragIndex === index ? 'border-signal' : 'border-hairline-strong',
                  ].join(' ')}
                >
                  <div className="flex items-center justify-between pb-1.5 font-mono text-[10px] text-ink-muted">
                    <span className="font-semibold text-ink">
                      P.{String(index + 1).padStart(2, '0')}
                    </span>
                    <span>{page.rotationDelta}°</span>
                  </div>

                  <div className="flex h-44 items-center justify-center overflow-hidden border border-hairline bg-[#141412] p-2">
                    <img
                      src={page.thumbnailUrl}
                      alt={`${page.sourceName} page ${page.pageIndex + 1}`}
                      style={{ transform: `rotate(${page.rotationDelta}deg)` }}
                      className="max-h-full max-w-full object-contain transition-transform"
                    />
                  </div>

                  <p className="mt-1.5 truncate font-mono text-[10px] text-ink-muted">
                    {page.sourceName}
                  </p>

                  <div className="mt-2 grid grid-cols-4 gap-1 border-t border-hairline pt-2">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => movePage(index, -1)}
                      aria-label={`${t.pdf.moveLeft} (${index + 1})`}
                      className="flex items-center justify-center border border-hairline bg-surface py-1.5 text-ink hover:border-ink disabled:opacity-35"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={index === pages.length - 1}
                      onClick={() => movePage(index, 1)}
                      aria-label={`${t.pdf.moveRight} (${index + 1})`}
                      className="flex items-center justify-center border border-hairline bg-surface py-1.5 text-ink hover:border-ink disabled:opacity-35"
                    >
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => rotatePage(index)}
                      aria-label={`${t.pdf.rotateRight} (${index + 1})`}
                      className="flex items-center justify-center border border-hairline bg-surface py-1.5 text-ink hover:border-signal hover:text-signal"
                    >
                      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePage(index)}
                      aria-label={`${t.pdf.deletePage} (${index + 1})`}
                      className="flex items-center justify-center border border-hairline bg-surface py-1.5 text-ink-muted hover:border-alert hover:text-alert"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* PDF Metadata Scrubber Sidebar */}
          <aside className="flex flex-col justify-between gap-4 border border-hairline bg-surface p-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
                <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
                  {t.pdf.metadataTitle}
                </h2>
                <div className="flex items-center gap-1.5">
                  {populatedFieldCount > 0 && (
                    <button
                      type="button"
                      aria-pressed={revealValues}
                      onClick={() => setRevealValues((prev) => !prev)}
                      className="inline-flex items-center gap-1 border border-hairline-strong bg-canvas px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink hover:border-signal"
                    >
                      {revealValues ? (
                        <EyeOff className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3 w-3 text-signal" aria-hidden="true" />
                      )}
                      {revealValues ? t.common.hideValues : t.common.revealValues}
                    </button>
                  )}
                  <span
                    className={[
                      'border px-2 py-0.5 font-mono text-[10px] font-semibold',
                      populatedFieldCount > 0 ? 'border-alert text-alert' : 'border-led text-led',
                    ].join(' ')}
                  >
                    {populatedFieldCount > 0 ? `${populatedFieldCount} LEAKS` : 'CLEAN'}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                {METADATA_KEYS.map((key) => {
                  const vals = aggregatedMetadata[key];
                  const hasLeak = vals.length > 0;
                  return (
                    <div
                      key={key}
                      className={[
                        'border p-2',
                        hasLeak ? 'border-alert/65 bg-canvas' : 'border-hairline bg-canvas/50',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                          {t.pdf.fields[key]}
                        </span>
                        {hasLeak ? (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-alert">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            {t.pdf.leakTag}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-led">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            {metadataWipedInPreview ? t.pdf.wipedTag : 'EMPTY'}
                          </span>
                        )}
                      </div>
                      <p
                        className={[
                          'mt-1 break-all font-mono text-xs transition-[filter]',
                          hasLeak ? 'text-alert' : 'text-ink-muted',
                          hasLeak && !revealValues ? 'nt-leak-blur' : '',
                        ].join(' ')}
                      >
                        {hasLeak ? vals.join(' | ') : '—'}
                      </p>
                    </div>
                  );
                })}
              </div>

              {populatedFieldCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setStripMetadata(true);
                    setMetadataWipedInPreview(true);
                  }}
                  className="w-full border border-hairline-strong bg-canvas px-3 py-2 font-mono text-xs text-ink hover:border-signal"
                >
                  {t.pdf.wipePreviewBtn}
                </button>
              )}

              <div className="border-t border-hairline pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={stripId}
                    className="font-mono text-[11px] uppercase tracking-wider text-ink"
                  >
                    {t.pdf.stripToggle}
                  </label>
                  <input
                    id={stripId}
                    type="checkbox"
                    checked={stripMetadata}
                    onChange={(e) => setStripMetadata(e.target.checked)}
                    className="h-4 w-4 accent-signal"
                  />
                </div>
                <p className="mt-1 font-mono text-[11px] text-ink-muted">{t.pdf.stripNote}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <FilenameInput
                value={outputName}
                onChange={(val) => {
                  userEditedNameRef.current = true;
                  setOutputName(val);
                }}
                extension="pdf"
                disabled={busy || pages.length === 0}
              />
              <button
                type="button"
                disabled={busy || pages.length === 0}
                onClick={() => void handleExport()}
                className="flex w-full items-center justify-center gap-2 border border-signal bg-signal px-4 py-3 font-mono text-xs font-bold tracking-wider text-canvas hover:bg-signal-hover disabled:opacity-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {busy ? t.pdf.exporting : t.pdf.exportBtn}
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
