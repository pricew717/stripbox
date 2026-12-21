import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Clock,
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
import { ToolGuide } from '../components/ToolGuide';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';
import {
  downloadBlob,
  formatBytes,
  getDefaultOutputBaseName,
  sanitizeFinalFilename,
} from '../utils/format';
import {
  EncryptedPdfError,
  exportSanitizedPdf,
  loadPdfFile,
  type LoadedPdfSource,
  type PdfMetadataInfo,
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
  const { consumePendingFiles, pdfState, setPdfState, showToast } = useWorkbench();
  const { sources, pages, stripMetadata, metadataStatus, outputName, userEditedName } = pdfState;

  const [revealValues, setRevealValues] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const addInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef<boolean>(true);

  const stripId = useId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (userEditedName) return;
    let nextName = '';
    if (sources.size === 1) {
      const only = Array.from(sources.values())[0];
      if (only) nextName = getDefaultOutputBaseName(only.fileName, 'clean');
    } else if (sources.size > 1) {
      nextName = 'merged-clean';
    }
    if (nextName !== outputName) {
      setPdfState((prev) => (prev.userEditedName ? prev : { ...prev, outputName: nextName }));
    }
  }, [sources, userEditedName, outputName, setPdfState]);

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
      const loadedList: LoadedPdfSource[] = [];
      let encryptedFailure = false;
      let genericFailure = false;

      try {
        for (const f of pdfs) {
          try {
            const loaded = await loadPdfFile(f);
            loadedList.push(loaded);
          } catch (err) {
            if (err instanceof EncryptedPdfError) {
              encryptedFailure = true;
            } else {
              genericFailure = true;
            }
          }
        }

        if (loadedList.length > 0) {
          setRevealValues(false);
          setPdfState((prev) => {
            const nextSources = new Map(prev.sources);
            for (const item of loadedList) {
              nextSources.set(item.sourceId, item);
            }
            return {
              ...prev,
              sources: nextSources,
              pages: [...prev.pages, ...loadedList.flatMap((item) => item.pages)],
              metadataStatus: 'detected',
            };
          });
        }

        if (encryptedFailure) {
          showToast(t.common.errorEncryptedPdf, 'error');
        } else if (genericFailure) {
          showToast(t.common.errorLoadPdf, 'error');
        }
      } finally {
        if (mountedRef.current) {
          setBusy(false);
        }
      }
    },
    [
      setPdfState,
      showToast,
      t.common.errorEncryptedPdf,
      t.common.errorLoadPdf,
      t.common.errorUnsupportedFile,
    ],
  );

  useEffect(() => {
    const queued = consumePendingFiles('/pdf');
    if (queued.length > 0) {
      void ingestPdfs(queued);
    }
  }, [consumePendingFiles, ingestPdfs]);

  const movePage = (index: number, delta: -1 | 1) => {
    setPdfState((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.pages.length) return prev;
      const nextPages = [...prev.pages];
      const [moved] = nextPages.splice(index, 1);
      nextPages.splice(target, 0, moved);
      return { ...prev, pages: nextPages };
    });
  };

  const rotatePage = (index: number) => {
    setPdfState((prev) => ({
      ...prev,
      pages: prev.pages.map((item, idx) =>
        idx === index ? { ...item, rotationDelta: (item.rotationDelta + 90) % 360 } : item,
      ),
    }));
  };

  const deletePage = (index: number) => {
    const target = pages[index];
    if (!target) return;
    URL.revokeObjectURL(target.thumbnailUrl);

    setPdfState((prev) => {
      const nextPages = prev.pages.filter((_, idx) => idx !== index);
      const activeSourceIds = new Set(nextPages.map((p) => p.sourceId));
      let sourcesChanged = false;
      const nextSources = new Map(prev.sources);
      for (const sourceId of prev.sources.keys()) {
        if (!activeSourceIds.has(sourceId)) {
          nextSources.delete(sourceId);
          sourcesChanged = true;
        }
      }
      if (nextPages.length === 0) {
        return {
          ...prev,
          pages: [],
          sources: new Map(),
          metadataStatus: 'detected',
          outputName: '',
          userEditedName: false,
        };
      }
      return {
        ...prev,
        pages: nextPages,
        sources: sourcesChanged ? nextSources : prev.sources,
      };
    });

    if (pages.length <= 1) {
      setRevealValues(false);
    }
  };

  const handleClearAll = () => {
    for (const p of pages) {
      URL.revokeObjectURL(p.thumbnailUrl);
    }
    setPdfState((prev) => ({
      ...prev,
      pages: [],
      sources: new Map(),
      metadataStatus: 'detected',
      outputName: '',
      userEditedName: false,
    }));
    setRevealValues(false);
  };

  const rawAggregatedMetadata = useMemo(() => {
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
    for (const src of sources.values()) {
      for (const key of METADATA_KEYS) {
        const val = src.metadata[key];
        if (val && !result[key].includes(val)) {
          result[key].push(val);
        }
      }
    }
    return result;
  }, [sources]);

  const rawPopulatedFieldCount = useMemo(
    () => METADATA_KEYS.filter((k) => rawAggregatedMetadata[k].length > 0).length,
    [rawAggregatedMetadata],
  );

  const visibleLeakCount = metadataStatus === 'wiped' ? 0 : rawPopulatedFieldCount;

  const handleExport = async () => {
    if (pages.length === 0) return;
    setBusy(true);
    try {
      const { blob } = await exportSanitizedPdf(sources, pages, stripMetadata);
      downloadBlob(blob, sanitizeFinalFilename(outputName, 'pdf', 'merged-clean'));
      if (stripMetadata) {
        setPdfState((prev) => ({ ...prev, metadataStatus: 'wiped' }));
      }
      showToast(t.pdf.exportedMessage, 'success');
    } catch (err) {
      showToast(
        err instanceof EncryptedPdfError ? t.common.errorEncryptedPdf : t.common.errorLoadPdf,
        'error',
      );
    } finally {
      if (mountedRef.current) {
        setBusy(false);
      }
    }
  };

  const totalSourceBytes = useMemo(() => {
    let sum = 0;
    for (const src of sources.values()) sum += src.fileSize;
    return sum;
  }, [sources]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-6 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-4">
        <h1
          id="main-heading"
          tabIndex={-1}
          className="font-sans text-2xl font-semibold tracking-tight text-ink"
        >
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
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-hairline-strong bg-surface px-3.5 py-2 font-sans text-sm font-medium text-ink transition-colors hover:bg-surface-raised"
            >
              <FilePlus className="h-3.5 w-3.5" aria-hidden="true" />
              {t.pdf.addMore}
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-hairline-strong bg-surface px-3.5 py-2 font-sans text-sm font-medium text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t.pdf.clearAll}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleExport()}
              className="inline-flex items-center gap-1.5 rounded-[10px] bg-action px-4 py-2 font-sans text-sm font-semibold text-action-ink transition-colors hover:bg-action-hover disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {busy ? t.pdf.exporting : t.pdf.exportBtn}
            </button>
          </div>
        )}
      </div>

      {pages.length === 0 ? (
        <div className="pt-2 md:pt-4">
          <Dropzone
            accept="application/pdf,.pdf"
            multiple
            label={t.common.dropPdfs}
            sublabel={t.common.supportedPdfs}
            onFiles={(files) => void ingestPdfs(files)}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 min-[860px]:grid-cols-[1fr_340px] min-[860px]:items-start">
          {/* Page Thumbnail Grid */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-hairline bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface-raised/60 px-4 py-2.5 font-mono text-xs">
              <span className="text-ink">
                {pages.length} {t.pdf.pagesLabel} · {sources.size} {t.pdf.filesLabel}
              </span>
              <span className="text-ink-muted">{formatBytes(totalSourceBytes)}</span>
            </div>

            <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4">
              {pages.map((page, index) => (
                <div
                  key={page.id}
                  draggable
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex === null || dragIndex === index) return;
                    const fromIdx = dragIndex;
                    setPdfState((prev) => {
                      const nextPages = [...prev.pages];
                      const [moved] = nextPages.splice(fromIdx, 1);
                      nextPages.splice(index, 0, moved);
                      return { ...prev, pages: nextPages };
                    });
                    setDragIndex(null);
                  }}
                  onDragEnd={() => setDragIndex(null)}
                  className={[
                    'flex flex-col justify-between rounded-[10px] border bg-canvas p-2.5 transition-colors',
                    dragIndex === index ? 'border-ink' : 'border-hairline-strong',
                  ].join(' ')}
                >
                  <div className="flex items-center justify-between pb-1.5 font-mono text-[11px] text-ink-muted">
                    <span className="font-medium text-ink">
                      P.{String(index + 1).padStart(2, '0')}
                    </span>
                    <span>{page.rotationDelta}°</span>
                  </div>

                  <div className="flex h-40 items-center justify-center overflow-hidden rounded-lg border border-hairline bg-surface-raised p-2">
                    <img
                      src={page.thumbnailUrl}
                      alt={`${page.sourceName} page ${page.pageIndex + 1}`}
                      style={{ transform: `rotate(${page.rotationDelta}deg)` }}
                      className="max-h-full max-w-full rounded object-contain transition-transform"
                    />
                  </div>

                  <p className="mt-1.5 truncate font-mono text-[11px] text-ink-muted">
                    {page.sourceName}
                  </p>

                  <div className="mt-2 grid grid-cols-4 gap-1 border-t border-hairline pt-2">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => movePage(index, -1)}
                      aria-label={`${t.pdf.moveLeft} (${index + 1})`}
                      className="flex items-center justify-center rounded-md border border-hairline bg-surface py-1.5 text-ink transition-colors hover:bg-surface-raised disabled:opacity-35"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={index === pages.length - 1}
                      onClick={() => movePage(index, 1)}
                      aria-label={`${t.pdf.moveRight} (${index + 1})`}
                      className="flex items-center justify-center rounded-md border border-hairline bg-surface py-1.5 text-ink transition-colors hover:bg-surface-raised disabled:opacity-35"
                    >
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => rotatePage(index)}
                      aria-label={`${t.pdf.rotateRight} (${index + 1})`}
                      className="flex items-center justify-center rounded-md border border-hairline bg-surface py-1.5 text-ink transition-colors hover:bg-surface-raised"
                    >
                      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePage(index)}
                      aria-label={`${t.pdf.deletePage} (${index + 1})`}
                      className="flex items-center justify-center rounded-md border border-hairline bg-surface py-1.5 text-ink-muted transition-colors hover:border-alert-border hover:text-alert"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* PDF Metadata Scrubber Sidebar */}
          <aside className="flex flex-col justify-between gap-4 rounded-xl border border-hairline bg-surface p-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
                <h2 className="font-sans text-xs font-semibold text-ink">
                  {t.pdf.metadataTitle}
                </h2>
                <div className="flex items-center gap-1.5">
                  {visibleLeakCount > 0 && (
                    <button
                      type="button"
                      aria-pressed={revealValues}
                      onClick={() => setRevealValues((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface px-2.5 py-1 font-sans text-[11px] font-medium text-ink transition-colors hover:bg-surface-raised"
                    >
                      {revealValues ? (
                        <EyeOff className="h-3 w-3 text-ink-muted" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3 w-3 text-ink-muted" aria-hidden="true" />
                      )}
                      {revealValues ? t.common.hideValues : t.common.revealValues}
                    </button>
                  )}
                  <span
                    className={[
                      'rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium',
                      visibleLeakCount === 0
                        ? 'border-clean-border bg-clean-bg text-clean'
                        : metadataStatus === 'staged'
                          ? 'border-hairline-strong bg-surface-raised text-ink'
                          : 'border-alert-border bg-alert-bg text-alert',
                    ].join(' ')}
                  >
                    {visibleLeakCount === 0
                      ? 'Clean'
                      : metadataStatus === 'staged'
                        ? `${t.pdf.stagedWipeTag} (${visibleLeakCount})`
                        : `${visibleLeakCount} leaks`}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                {METADATA_KEYS.map((key) => {
                  const vals = rawAggregatedMetadata[key];
                  const originallyHadLeak = vals.length > 0;
                  const isWiped = originallyHadLeak && metadataStatus === 'wiped';
                  const isStaged = originallyHadLeak && metadataStatus === 'staged';
                  const isActiveLeak = originallyHadLeak && metadataStatus === 'detected';

                  return (
                    <div
                      key={key}
                      className={[
                        'rounded-[10px] border p-2.5',
                        isActiveLeak
                          ? 'border-alert-border bg-alert-bg/50'
                          : isStaged
                            ? 'border-hairline-strong bg-surface-raised/60'
                            : 'border-hairline bg-canvas/70',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-[11px] font-medium text-ink">
                          {t.pdf.fields[key]}
                        </span>
                        {isActiveLeak ? (
                          <span className="inline-flex items-center gap-1 font-sans text-[11px] font-medium text-alert">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            {t.pdf.leakTag}
                          </span>
                        ) : isStaged ? (
                          <span className="inline-flex items-center gap-1 font-sans text-[11px] font-medium text-ink-muted">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {t.pdf.stagedWipeTag}
                          </span>
                        ) : isWiped ? (
                          <span className="inline-flex items-center gap-1 font-sans text-[11px] text-clean">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            {t.pdf.wipedTag}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-sans text-[11px] text-clean">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            Empty
                          </span>
                        )}
                      </div>
                      <p
                        className={[
                          'mt-1 break-all font-mono text-xs transition-[filter]',
                          isActiveLeak
                            ? 'text-alert'
                            : isStaged
                              ? 'text-ink-muted line-through'
                              : 'text-ink-muted',
                          (isActiveLeak || isStaged) && !revealValues ? 'nt-leak-blur' : '',
                        ].join(' ')}
                      >
                        {originallyHadLeak && !isWiped ? vals.join(' | ') : '—'}
                      </p>
                    </div>
                  );
                })}
              </div>

              {rawPopulatedFieldCount > 0 && metadataStatus === 'detected' && (
                <button
                  type="button"
                  onClick={() => {
                    setPdfState((prev) => ({
                      ...prev,
                      stripMetadata: true,
                      metadataStatus: 'staged',
                    }));
                  }}
                  className="w-full rounded-[10px] border border-hairline-strong bg-surface px-3 py-2 font-sans text-xs font-medium text-ink transition-colors hover:bg-surface-raised"
                >
                  {t.pdf.wipePreviewBtn}
                </button>
              )}

              <div className="border-t border-hairline pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={stripId}
                    className="font-sans text-xs font-medium text-ink"
                  >
                    {t.pdf.stripToggle}
                  </label>
                  <input
                    id={stripId}
                    type="checkbox"
                    checked={stripMetadata}
                    onChange={(e) => {
                      const nextChecked = e.target.checked;
                      setPdfState((prev) => ({
                        ...prev,
                        stripMetadata: nextChecked,
                        metadataStatus: nextChecked ? prev.metadataStatus : 'detected',
                      }));
                    }}
                    className="h-4 w-4 accent-action"
                  />
                </div>
                <p className="mt-1 font-sans text-xs text-ink-muted">{t.pdf.stripNote}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <FilenameInput
                value={outputName}
                onChange={(val) => {
                  setPdfState((prev) => ({
                    ...prev,
                    userEditedName: true,
                    outputName: val,
                  }));
                }}
                extension="pdf"
                disabled={busy || pages.length === 0}
              />
              <button
                type="button"
                disabled={busy || pages.length === 0}
                onClick={() => void handleExport()}
                className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-action px-4 py-2.5 font-sans text-xs font-semibold text-action-ink transition-colors hover:bg-action-hover disabled:opacity-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {busy ? t.pdf.exporting : t.pdf.exportBtn}
              </button>
            </div>
          </aside>
        </div>
      )}

      <ToolGuide guide={t.guides.pdf} />
    </div>
  );
};
