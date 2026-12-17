import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Dropzone } from '../components/Dropzone';
import { FilenameInput } from '../components/FilenameInput';
import { ToolGuide } from '../components/ToolGuide';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';
import { loadImageFromFile, validateImageFile } from '../utils/canvas';
import { createSampleImageFile } from '../utils/sampleImage';
import {
  inspectImageMetadata,
  scrubImageMetadata,
  type MetadataReport,
  type ScrubResult,
} from '../utils/exif';
import {
  copyImageBlobToClipboard,
  downloadBlob,
  formatBytes,
  getDefaultOutputBaseName,
  sanitizeFinalFilename,
} from '../utils/format';
import { useCopyFeedback } from '../utils/useCopyFeedback';

export const ExifTool: React.FC = () => {
  const t = useLocale();
  const { activeImage, setActiveImage, clearActiveImage, showToast } = useWorkbench();

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [report, setReport] = useState<MetadataReport | null>(null);
  const [scrubResult, setScrubResult] = useState<ScrubResult | null>(null);
  const [revealValues, setRevealValues] = useState(false);
  const [outputName, setOutputName] = useState('');
  const [busy, setBusy] = useState(false);
  const [filterText, setFilterText] = useState('');
  const { copied, triggerCopied, resetCopied } = useCopyFeedback();

  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const lastLoadedImageIdRef = useRef<number | null>(null);
  const initialReportRef = useRef<MetadataReport | null>(null);
  const sourceFileRef = useRef<File | null>(null);
  sourceFileRef.current = sourceFile;

  const revokePreview = useCallback((url: string | null) => {
    if (url) URL.revokeObjectURL(url);
  }, []);

  useEffect(() => {
    return () => {
      revokePreview(previewUrl);
    };
  }, [previewUrl, revokePreview]);

  const loadFile = useCallback(
    async (file: File) => {
      setBusy(true);
      setScrubResult(null);
      setRevealValues(false);
      setFilterText('');
      resetCopied();
      try {
        const [loaded, meta] = await Promise.all([
          loadImageFromFile(file),
          inspectImageMetadata(file),
        ]);
        setPreviewUrl((prev) => {
          revokePreview(prev);
          return loaded.objectUrl;
        });
        setSourceFile(file);
        setOutputName(getDefaultOutputBaseName(file.name, 'clean'));
        setDimensions({ width: loaded.width, height: loaded.height });
        initialReportRef.current = meta;
        setReport(meta);
        if (typeof window !== 'undefined' && window.scrollY > 0) {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      } catch {
        if (!sourceFileRef.current) {
          lastLoadedImageIdRef.current = null;
          clearActiveImage();
        }
        showToast(t.common.errorLoadImage, 'error');
      } finally {
        setBusy(false);
      }
    },
    [clearActiveImage, revokePreview, resetCopied, showToast, t.common.errorLoadImage],
  );

  useEffect(() => {
    if (!activeImage) return;
    if (lastLoadedImageIdRef.current === activeImage.id) return;
    lastLoadedImageIdRef.current = activeImage.id;
    void loadFile(activeImage.file);
  }, [activeImage, loadFile]);

  const handleSelectFile = useCallback(
    async (file: File) => {
      const valid = await validateImageFile(file);
      if (!valid) {
        showToast(t.common.errorLoadImage, 'error');
        return;
      }
      setActiveImage(file);
    },
    [setActiveImage, showToast, t.common.errorLoadImage],
  );

  const handleScrub = async () => {
    if (!sourceFile || !report || scrubResult) return;
    setBusy(true);
    try {
      const baselineReport = initialReportRef.current ?? report;
      const result = await scrubImageMetadata(sourceFile, baselineReport);
      setScrubResult(result);
      setReport(result.verifiedReport);
    } catch {
      showToast(t.common.errorLoadImage, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleClear = () => {
    lastLoadedImageIdRef.current = null;
    initialReportRef.current = null;
    clearActiveImage();
    setPreviewUrl((prev) => {
      revokePreview(prev);
      return null;
    });
    setSourceFile(null);
    setOutputName('');
    setDimensions(null);
    setReport(null);
    setScrubResult(null);
    setRevealValues(false);
    setFilterText('');
    resetCopied();
  };

  const handleCopyClean = async () => {
    if (!scrubResult) return;
    try {
      await copyImageBlobToClipboard(scrubResult.blob);
      triggerCopied();
      showToast(t.common.copiedToClipboard, 'success');
    } catch {
      showToast(t.common.clipboardUnsupported, 'error');
    }
  };

  const filteredTags = useMemo(() => {
    if (!report) return [];
    const q = filterText.trim().toLowerCase();
    if (!q) return report.tags;
    return report.tags.filter(
      (tag) =>
        tag.key.toLowerCase().includes(q) ||
        tag.segment.toLowerCase().includes(q) ||
        tag.value.toLowerCase().includes(q),
    );
  }, [report, filterText]);

  const riskCards = useMemo(() => {
    if (!report) return [];
    return [
      {
        id: 'gps',
        label: t.exif.riskCategories.gps,
        detected: report.risks.gps.detected,
        summary: report.risks.gps.display ?? t.exif.riskClean,
      },
      {
        id: 'device',
        label: t.exif.riskCategories.device,
        detected: report.risks.device.detected,
        summary: report.risks.device.details.join(' · ') || t.exif.riskClean,
      },
      {
        id: 'software',
        label: t.exif.riskCategories.software,
        detected: report.risks.software.detected,
        summary: report.risks.software.details.join(' · ') || t.exif.riskClean,
      },
      {
        id: 'timestamp',
        label: t.exif.riskCategories.timestamp,
        detected: report.risks.timestamp.detected,
        summary: report.risks.timestamp.details.join(' · ') || t.exif.riskClean,
      },
      {
        id: 'lens',
        label: t.exif.riskCategories.lens,
        detected: report.risks.lens.detected,
        summary: report.risks.lens.details.join(' · ') || t.exif.riskClean,
      },
    ];
  }, [report, t.exif]);

  const handleLoadSample = async () => {
    setBusy(true);
    try {
      const sample = await createSampleImageFile();
      setActiveImage(sample);
    } catch {
      showToast(t.common.errorLoadImage, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-6 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-4">
        <h1
          id="main-heading"
          tabIndex={-1}
          className="scroll-mt-24 font-sans text-2xl font-semibold tracking-tight text-ink"
        >
          {t.exif.heading}
        </h1>
        {sourceFile && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={replaceInputRef}
              type="file"
              accept="image/*"
              className="visually-hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleSelectFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => replaceInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-hairline-strong bg-surface px-3.5 py-2 font-sans text-sm font-medium text-ink transition-colors hover:bg-surface-raised"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t.common.replaceFile}
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-hairline-strong bg-surface px-3.5 py-2 font-sans text-sm font-medium text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t.common.clear}
            </button>
          </div>
        )}
      </div>

      {!sourceFile ? (
        <div className="grid grid-cols-1 gap-5 pt-2 min-[860px]:grid-cols-[1fr_320px] md:pt-4">
          <Dropzone
            accept="image/*"
            label={t.common.dropImage}
            sublabel={t.common.supportedImages}
            onFiles={(files) => {
              if (files[0]) void handleSelectFile(files[0]);
            }}
            sampleAction={{
              label: t.common.trySampleImage,
              onClick: () => void handleLoadSample(),
              disabled: busy,
            }}
          />
          <aside className="rounded-xl border border-hairline bg-surface p-5">
            <h2 className="font-sans text-sm font-semibold text-ink">
              {t.exif.emptyChecklistTitle}
            </h2>
            <ul className="mt-3.5 flex flex-col gap-3">
              {t.exif.emptyChecklist.map((item) => (
                <li
                  key={item}
                  className="flex items-center gap-2.5 border-b border-hairline pb-3 font-sans text-sm text-ink-muted last:border-b-0 last:pb-0"
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-dim" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 min-[860px]:grid-cols-[1fr_360px] min-[860px]:items-start">
            {/* Left Stage: Image Preview & Verification */}
            <div className="flex flex-col overflow-hidden rounded-xl border border-hairline bg-surface">
              <div className="nt-checkerboard flex max-h-[60vh] min-h-[260px] flex-1 items-center justify-center overflow-hidden p-4">
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt={sourceFile.name}
                    className="max-h-[calc(60vh-2rem)] max-w-full rounded-lg border border-hairline object-contain"
                  />
                )}
              </div>

              {/* Telemetry Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-surface-raised/60 px-4 py-2.5 font-mono text-xs">
                <span className="truncate font-medium text-ink">{sourceFile.name}</span>
                <span className="text-ink-muted">
                  {dimensions ? `${dimensions.width}×${dimensions.height}px` : '—'} ·{' '}
                  {formatBytes(sourceFile.size)} · {sourceFile.type || 'image'}
                </span>
              </div>

              {/* Scrubbed Verification Banner */}
              {scrubResult && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex flex-col gap-3 border-t border-clean-border bg-clean-bg/60 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-sans text-xs font-semibold text-clean">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {t.exif.verifiedBadgePrefix} ·{' '}
                        <span className="font-mono">
                          {scrubResult.removedCount} {t.exif.tagsRemovedSuffix}
                        </span>{' '}
                        · {scrubResult.gpsWiped ? t.exif.gpsWiped : t.exif.noGpsPresent}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-ink-muted">
                      {formatBytes(scrubResult.originalSize)} →{' '}
                      {formatBytes(scrubResult.scrubbedSize)}
                    </span>
                  </div>

                  {report && (
                    <div className="flex flex-col gap-1 border-t border-clean-border/60 pt-2 font-sans text-xs text-ink-muted">
                      <p>
                        <span className="font-mono font-medium text-clean">
                          {report.privacyTagCount} {t.exif.sensitiveTagsSuffix}
                        </span>
                        {report.iccTagCount > 0 && (
                          <span>
                            {' '}
                            ·{' '}
                            <span className="font-mono text-ink">
                              {report.iccTagCount} {t.exif.harmlessIccSuffix}
                            </span>
                          </span>
                        )}
                      </p>
                      <p>
                        {t.exif.reencodeSizeNote}{' '}
                        <Link
                          to="/compress"
                          className="font-medium text-ink underline decoration-hairline-strong underline-offset-4 transition-colors hover:text-ink-muted"
                        >
                          {t.exif.shrinkInCompress}
                        </Link>
                      </p>
                    </div>
                  )}

                  {(() => {
                    const scrubExt =
                      scrubResult.mimeType === 'image/jpeg'
                        ? 'jpg'
                        : scrubResult.mimeType === 'image/webp'
                          ? 'webp'
                          : 'png';
                    return (
                      <>
                        <FilenameInput
                          value={outputName}
                          onChange={setOutputName}
                          extension={scrubExt}
                        />

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              downloadBlob(
                                scrubResult.blob,
                                sanitizeFinalFilename(outputName, scrubExt, 'clean-image'),
                              )
                            }
                            className="inline-flex items-center gap-2 rounded-[10px] bg-action px-4 py-2 font-sans text-xs font-medium text-action-ink transition-colors hover:bg-action-hover"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            {t.exif.downloadClean}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyClean()}
                            className={[
                              'inline-flex items-center gap-2 rounded-[10px] border px-4 py-2 font-sans text-xs font-medium transition-colors',
                              copied
                                ? 'border-clean-border bg-clean-bg text-clean'
                                : 'border-hairline-strong bg-surface text-ink hover:bg-surface-raised',
                            ].join(' ')}
                          >
                            {copied ? (
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            {copied ? t.common.copiedInline : t.common.copyClipboard}
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Right Sidebar: Privacy Risk Report + Scrub Action */}
            <aside className="scroll-mt-24 flex flex-col justify-between gap-4 rounded-xl border border-hairline bg-surface p-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
                  <h2 className="font-sans text-sm font-semibold text-ink">
                    {t.exif.riskReportTitle}
                  </h2>
                  <div className="flex items-center gap-1.5">
                    {report && report.privacyTagCount > 0 && (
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
                    {report && (
                      <span
                        className={[
                          'rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium',
                          report.highRiskCount > 0
                            ? 'border-alert-border bg-alert-bg text-alert'
                            : 'border-clean-border bg-clean-bg text-clean',
                        ].join(' ')}
                      >
                        {report.privacyTagCount} {t.exif.privacyTagsSuffix}
                      </span>
                    )}
                  </div>
                </div>

                {scrubResult && report && report.privacyTagCount === 0 && report.iccTagCount > 0 && (
                  <p className="mt-2.5 flex items-center justify-between rounded-lg border border-hairline bg-canvas px-3 py-2 font-sans text-xs text-ink-muted">
                    <span>{t.exif.safeColorProfileLabel}</span>
                    <span className="font-mono">{report.iccTagCount} tags</span>
                  </p>
                )}

                <div className="mt-3 flex flex-col gap-2">
                  {riskCards.map((risk) => (
                    <div
                      key={risk.id}
                      className={[
                        'rounded-[10px] border p-3',
                        risk.detected
                          ? 'border-alert-border bg-alert-bg/50'
                          : 'border-hairline bg-canvas/70',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-xs font-medium text-ink">
                          {risk.label}
                        </span>
                        <span
                          className={[
                            'inline-flex items-center gap-1 font-sans text-[11px] font-medium',
                            risk.detected ? 'text-alert' : 'text-clean',
                          ].join(' ')}
                        >
                          {risk.detected ? (
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          )}
                          {risk.detected ? t.exif.riskDetected : t.exif.riskClean}
                        </span>
                      </div>
                      <p
                        className={[
                          'mt-1 break-all font-mono text-xs transition-[filter]',
                          risk.detected ? 'text-alert' : 'text-ink-muted',
                          risk.detected && !revealValues ? 'nt-leak-blur' : '',
                        ].join(' ')}
                      >
                        {risk.summary}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={busy || Boolean(scrubResult)}
                onClick={() => void handleScrub()}
                className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-action px-4 py-3 font-sans text-sm font-semibold text-action-ink transition-colors hover:bg-action-hover disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                {busy
                  ? t.common.processing
                  : scrubResult
                    ? t.exif.scrubAgainButton
                    : t.exif.scrubButton}
              </button>
            </aside>
          </div>

          {/* Raw Metadata Monospace Table */}
          <section className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="raw-exif-heading"
                className="scroll-mt-24 font-sans text-xs font-semibold text-ink"
              >
                {t.exif.tableTitle}{' '}
                <span className="font-mono text-ink-muted">({filteredTags.length})</span>
                {scrubResult && report && report.privacyTagCount === 0 && (
                  <>
                    <span className="ml-2 inline-flex items-center rounded-full border border-clean-border bg-clean-bg px-2 py-0.5 font-mono text-[11px] font-medium text-clean">
                      {report.privacyTagCount} {t.exif.sensitiveTagsSuffix}
                    </span>
                    {report.iccTagCount > 0 && (
                      <span className="ml-1.5 inline-flex items-center rounded-full border border-hairline-strong bg-canvas px-2 py-0.5 font-mono text-[11px] font-medium text-ink-muted">
                        {report.iccTagCount} {t.exif.harmlessIccSuffix}
                      </span>
                    )}
                  </>
                )}
              </h2>
              <label className="flex items-center gap-2">
                <span className="visually-hidden">{t.exif.filterPlaceholder}</span>
                <input
                  type="search"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder={t.exif.filterPlaceholder}
                  className="rounded-[10px] border border-hairline-strong bg-surface px-3 py-1.5 font-sans text-xs text-ink placeholder:text-ink-dim focus:border-ink focus:outline-none"
                />
              </label>
            </div>

            {scrubResult && report && report.privacyTagCount === 0 && report.iccTagCount > 0 && (
              <div className="rounded-xl border border-clean-border bg-clean-bg/40 px-4 py-3 font-sans text-xs text-ink">
                {t.exif.iccPostScrubNoticePrefix}{' '}
                <span className="font-mono font-semibold">{report.iccTagCount}</span>{' '}
                {t.exif.iccPostScrubNoticeSuffix}
              </div>
            )}

            {report && report.tags.length === 0 ? (
              <div className="rounded-xl border border-hairline bg-surface p-6 text-center font-sans text-xs text-ink-muted">
                {scrubResult ? t.exif.scrubbedCleanNotice : t.exif.noTagsFound}
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="raw-exif-heading"
                className="nt-table-wrapper"
              >
                <table>
                  <caption className="visually-hidden">{t.exif.tableCaption}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t.exif.colKey}</th>
                      <th scope="col">{t.exif.colCategory}</th>
                      <th scope="col">{t.exif.colRisk}</th>
                      <th scope="col">{t.exif.colValue}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTags.map((tag, idx) => (
                      <tr key={`${tag.segment}-${tag.key}-${idx}`}>
                        <th
                          scope="row"
                          className="font-mono text-xs font-medium text-ink"
                        >
                          {tag.key}
                        </th>
                        <td
                          data-label={t.exif.colCategory}
                          className="font-mono text-xs text-ink-muted"
                        >
                          {tag.segment}
                        </td>
                        <td data-label={t.exif.colRisk} className="font-sans text-xs">
                          {tag.isHighRisk ? (
                            <span className="inline-flex items-center rounded-full border border-alert-border bg-alert-bg px-2 py-0.5 text-[11px] font-medium text-alert">
                              Leak
                            </span>
                          ) : tag.segment === 'ICC' ? (
                            <span className="inline-flex items-center rounded-full border border-clean-border bg-clean-bg px-2 py-0.5 text-[11px] font-medium text-clean">
                              {t.exif.safeColorProfileLabel}
                            </span>
                          ) : (
                            <span className="text-ink-muted">Info</span>
                          )}
                        </td>
                        <td
                          data-label={t.exif.colValue}
                          className={[
                            'break-all font-mono text-xs transition-[filter]',
                            tag.isHighRisk ? 'text-alert' : 'text-ink',
                            tag.segment !== 'ICC' && !revealValues ? 'nt-leak-blur' : '',
                          ].join(' ')}
                        >
                          {tag.value}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <ToolGuide guide={t.guides.exif} />
    </div>
  );
};
