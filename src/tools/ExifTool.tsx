import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';
import { loadImageFromFile } from '../utils/canvas';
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

export const ExifTool: React.FC = () => {
  const t = useLocale();
  const { consumePendingFile, showToast } = useWorkbench();

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [report, setReport] = useState<MetadataReport | null>(null);
  const [scrubResult, setScrubResult] = useState<ScrubResult | null>(null);
  const [revealValues, setRevealValues] = useState(false);
  const [outputName, setOutputName] = useState('');
  const [busy, setBusy] = useState(false);
  const [filterText, setFilterText] = useState('');

  const replaceInputRef = useRef<HTMLInputElement | null>(null);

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
        setReport(meta);
      } catch {
        showToast(t.common.errorLoadImage, 'error');
      } finally {
        setBusy(false);
      }
    },
    [revokePreview, showToast, t.common.errorLoadImage],
  );

  useEffect(() => {
    const queued = consumePendingFile('/exif');
    if (queued) {
      void loadFile(queued);
    }
  }, [consumePendingFile, loadFile]);

  const handleScrub = async () => {
    if (!sourceFile || !report) return;
    setBusy(true);
    try {
      const result = await scrubImageMetadata(sourceFile, report);
      setScrubResult(result);
      // Update Risk Report and Raw Inspector to reflect verified clean post-scrub state
      setReport({
        totalTags: 0,
        highRiskCount: 0,
        risks: {
          gps: { detected: false },
          device: { detected: false, details: [] },
          software: { detected: false, details: [] },
          timestamp: { detected: false, details: [] },
          lens: { detected: false, details: [] },
        },
        tags: [],
      });
    } catch {
      showToast(t.common.errorLoadImage, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleClear = () => {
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
  };

  const handleCopyClean = async () => {
    if (!scrubResult) return;
    try {
      await copyImageBlobToClipboard(scrubResult.blob);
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

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-3 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
        <h1 id="main-heading" tabIndex={-1} className="font-sans text-lg font-bold tracking-tight text-ink">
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
                if (f) void loadFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => replaceInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 border border-hairline-strong bg-surface px-3 py-1.5 font-mono text-xs text-ink hover:border-ink"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t.common.replaceFile}
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 border border-hairline-strong bg-surface px-3 py-1.5 font-mono text-xs text-ink-muted hover:text-ink"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t.common.clear}
            </button>
          </div>
        )}
      </div>

      {!sourceFile ? (
        <div className="grid grid-cols-1 gap-4 min-[860px]:grid-cols-[1fr_320px]">
          <Dropzone
            accept="image/*"
            label={t.common.dropImage}
            sublabel={t.common.supportedImages}
            onFiles={(files) => {
              if (files[0]) void loadFile(files[0]);
            }}
          />
          <aside className="border border-hairline bg-surface p-4">
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink-muted">
              {t.exif.emptyChecklistTitle}
            </h2>
            <ul className="mt-3 flex flex-col gap-2">
              {t.exif.emptyChecklist.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 border-b border-hairline pb-2 font-mono text-xs text-ink last:border-b-0 last:pb-0"
                >
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 bg-signal" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 min-[860px]:grid-cols-[1fr_350px] min-[860px]:items-start">
            {/* Left Stage: Image Preview & Verification */}
            <div className="flex flex-col border border-hairline bg-surface">
              <div className="nt-checkerboard flex max-h-[62vh] min-h-[260px] flex-1 items-center justify-center overflow-hidden p-3">
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt={sourceFile.name}
                    className="max-h-[calc(62vh-1.5rem)] max-w-full border border-hairline object-contain"
                  />
                )}
              </div>

              {/* Telemetry Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline bg-surface-raised px-4 py-2.5 font-mono text-xs">
                <span className="truncate text-ink">{sourceFile.name}</span>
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
                  className="flex flex-col gap-3 border-t border-led bg-canvas p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-mono text-xs font-semibold text-led">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {t.exif.verifiedBadgePrefix} · {scrubResult.removedCount}{' '}
                        {t.exif.tagsRemovedSuffix} ·{' '}
                        {scrubResult.gpsWiped ? t.exif.gpsWiped : t.exif.noGpsPresent}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-ink-muted">
                      {formatBytes(scrubResult.originalSize)} →{' '}
                      {formatBytes(scrubResult.scrubbedSize)}
                    </span>
                  </div>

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
                            className="inline-flex items-center gap-2 border border-signal bg-signal px-4 py-2 font-mono text-xs font-semibold text-canvas hover:bg-signal-hover"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            {t.exif.downloadClean}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyClean()}
                            className="inline-flex items-center gap-2 border border-hairline-strong bg-surface px-4 py-2 font-mono text-xs text-ink hover:border-ink"
                          >
                            <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                            {t.common.copyClipboard}
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Right Sidebar: Privacy Risk Report + Scrub Action */}
            <aside className="flex flex-col justify-between gap-4 border border-hairline bg-surface p-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
                  <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
                    {t.exif.riskReportTitle}
                  </h2>
                  <div className="flex items-center gap-1.5">
                    {report && report.totalTags > 0 && (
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
                    {report && (
                      <span
                        className={[
                          'border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase',
                          report.highRiskCount > 0
                            ? 'border-alert text-alert'
                            : 'border-led text-led',
                        ].join(' ')}
                      >
                        {report.totalTags} TAGS
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-col gap-2">
                  {riskCards.map((risk) => (
                    <div
                      key={risk.id}
                      className={[
                        'border p-2.5',
                        risk.detected
                          ? 'border-alert/70 bg-canvas'
                          : 'border-hairline bg-canvas/50',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] uppercase tracking-wider text-ink-muted">
                          {risk.label}
                        </span>
                        <span
                          className={[
                            'inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase',
                            risk.detected ? 'text-alert' : 'text-ink-muted',
                          ].join(' ')}
                        >
                          {risk.detected ? (
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ShieldCheck className="h-3 w-3 text-led" aria-hidden="true" />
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
                disabled={busy}
                onClick={() => void handleScrub()}
                className="flex w-full items-center justify-center gap-2 border border-signal bg-signal px-4 py-3 font-mono text-xs font-bold tracking-wider text-canvas hover:bg-signal-hover disabled:opacity-50"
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
          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="raw-exif-heading" className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
                {t.exif.tableTitle} ({filteredTags.length})
              </h2>
              <label className="flex items-center gap-2">
                <span className="visually-hidden">{t.exif.filterPlaceholder}</span>
                <input
                  type="search"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder={t.exif.filterPlaceholder}
                  className="border border-hairline-strong bg-surface px-3 py-1.5 font-mono text-xs text-ink placeholder:text-ink-dim"
                />
              </label>
            </div>

            {report && report.tags.length === 0 ? (
              <div className="border border-hairline bg-surface p-6 text-center font-mono text-xs text-ink-muted">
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
                        <td data-label={t.exif.colRisk} className="font-mono text-xs">
                          {tag.isHighRisk ? (
                            <span className="inline-flex items-center gap-1 border border-alert/70 px-1.5 py-0.5 text-[10px] font-semibold text-alert">
                              LEAK
                            </span>
                          ) : (
                            <span className="text-ink-muted">INFO</span>
                          )}
                        </td>
                        <td
                          data-label={t.exif.colValue}
                          className={[
                            'break-all font-mono text-xs transition-[filter]',
                            tag.isHighRisk ? 'text-alert' : 'text-ink',
                            !revealValues ? 'nt-leak-blur' : '',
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
    </div>
  );
};
