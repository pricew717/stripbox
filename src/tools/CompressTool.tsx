import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ClipboardCopy, Download, MoveHorizontal, RefreshCw, Trash2 } from 'lucide-react';
import { Dropzone } from '../components/Dropzone';
import { FilenameInput } from '../components/FilenameInput';
import { RangeSlider } from '../components/RangeSlider';
import { ToolGuide } from '../components/ToolGuide';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';
import {
  detectAvifEncodeSupport,
  detectWebpEncodeSupport,
  loadImageFromFile,
  pngHasMetadata,
  qualityToPngColors,
  reencodeImage,
  reencodeToTargetSize,
  resolveActualMimeAndExt,
  validateImageFile,
} from '../utils/canvas';
import { createSampleImageFile } from '../utils/sampleImage';
import {
  copyImageBlobToClipboard,
  downloadBlob,
  formatBytes,
  formatDeltaPercent,
  getDefaultOutputBaseName,
  sanitizeFinalFilename,
} from '../utils/format';
import { useCopyFeedback } from '../utils/useCopyFeedback';

type OutputFormat = 'image/webp' | 'image/jpeg' | 'image/png' | 'image/avif';

const FORMAT_META: { mime: OutputFormat; label: string; ext: string }[] = [
  { mime: 'image/webp', label: 'WebP', ext: 'webp' },
  { mime: 'image/jpeg', label: 'JPEG', ext: 'jpg' },
  { mime: 'image/png', label: 'PNG', ext: 'png' },
  { mime: 'image/avif', label: 'AVIF', ext: 'avif' },
];

const MIN_TARGET_KB = 10;
const MAX_TARGET_KB = 20000;
const MIN_DIM = 16;
const MAX_DIM = 16000;

export const CompressTool: React.FC = () => {
  const t = useLocale();
  const { activeImage, setActiveImage, clearActiveImage, showToast } = useWorkbench();

  const avifSupported = useMemo(() => detectAvifEncodeSupport(), []);
  const webpSupported = useMemo(() => detectWebpEncodeSupport(), []);

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceBuffer, setSourceBuffer] = useState<ArrayBuffer | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [origUrl, setOrigUrl] = useState<string | null>(null);
  const [origDims, setOrigDims] = useState<{ width: number; height: number } | null>(null);

  const [format, setFormat] = useState<OutputFormat>(() =>
    webpSupported ? 'image/webp' : 'image/jpeg',
  );
  const [quality, setQuality] = useState<number>(80);
  const [resizeEnabled, setResizeEnabled] = useState<boolean>(false);
  const [maxWidth, setMaxWidth] = useState<number>(1920);
  const [maxWidthInput, setMaxWidthInput] = useState<string>('1920');
  const [maxHeight, setMaxHeight] = useState<number>(1080);
  const [maxHeightInput, setMaxHeightInput] = useState<string>('1080');
  const [stripExif, setStripExif] = useState<boolean>(true);
  const [targetSizeEnabled, setTargetSizeEnabled] = useState<boolean>(false);
  const [targetKb, setTargetKb] = useState<number>(500);
  const [targetKbInput, setTargetKbInput] = useState<string>('500');
  const [allowAutoResize, setAllowAutoResize] = useState<boolean>(false);
  const [targetMeta, setTargetMeta] = useState<{
    quality: number;
    metTarget: boolean;
    downscaled: boolean;
  } | null>(null);
  const [keptOriginal, setKeptOriginal] = useState<boolean>(false);
  const [loadingSample, setLoadingSample] = useState<boolean>(false);
  const [outputName, setOutputName] = useState<string>('');
  const { copied, triggerCopied, resetCopied } = useCopyFeedback();

  const [compressedBlob, setCompressedBlob] = useState<Blob | null>(null);
  const [compressedUrl, setCompressedUrl] = useState<string | null>(null);
  const [compressedDims, setCompressedDims] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [encoding, setEncoding] = useState<boolean>(false);

  const [splitPercent, setSplitPercent] = useState<number>(50);
  const compareRef = useRef<HTMLDivElement | null>(null);
  const draggingSplitRef = useRef<boolean>(false);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const lastLoadedImageIdRef = useRef<number | null>(null);
  const sourceFileRef = useRef<File | null>(null);
  sourceFileRef.current = sourceFile;

  const resizeId = useId();
  const maxWId = useId();
  const maxHId = useId();
  const stripExifId = useId();
  const targetToggleId = useId();
  const targetKbId = useId();
  const allowAutoResizeId = useId();

  useEffect(() => {
    return () => {
      if (origUrl) URL.revokeObjectURL(origUrl);
    };
  }, [origUrl]);

  useEffect(() => {
    return () => {
      if (compressedUrl) URL.revokeObjectURL(compressedUrl);
    };
  }, [compressedUrl]);

  const clearCompressedOutput = useCallback(() => {
    setCompressedUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCompressedBlob(null);
    setCompressedDims(null);
    setTargetMeta(null);
    setKeptOriginal(false);
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      try {
        const [loaded, buf] = await Promise.all([loadImageFromFile(file), file.arrayBuffer()]);
        clearCompressedOutput();
        setOrigUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return loaded.objectUrl;
        });
        setSourceFile(file);
        setOutputName(getDefaultOutputBaseName(file.name, 'compressed'));
        setSourceBuffer(buf);
        setLoadedImg(loaded.img);
        setOrigDims({ width: loaded.width, height: loaded.height });
        setMaxWidth(loaded.width);
        setMaxWidthInput(String(loaded.width));
        setMaxHeight(loaded.height);
        setMaxHeightInput(String(loaded.height));
        setSplitPercent(50);
        resetCopied();
      } catch {
        if (!sourceFileRef.current) {
          lastLoadedImageIdRef.current = null;
          clearActiveImage();
        }
        showToast(t.common.errorLoadImage, 'error');
      }
    },
    [clearActiveImage, clearCompressedOutput, resetCopied, showToast, t.common.errorLoadImage],
  );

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

  const handleLoadSample = async () => {
    setLoadingSample(true);
    try {
      const sample = await createSampleImageFile();
      setActiveImage(sample);
    } catch {
      showToast(t.common.errorLoadImage, 'error');
    } finally {
      setLoadingSample(false);
    }
  };

  const commitTargetKb = useCallback(
    (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) {
        setTargetKbInput(String(targetKb));
        return;
      }
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed)) {
        setTargetKbInput(String(targetKb));
        return;
      }
      const clamped = Math.max(MIN_TARGET_KB, Math.min(MAX_TARGET_KB, Math.round(parsed)));
      setTargetKb(clamped);
      setTargetKbInput(String(clamped));
    },
    [targetKb],
  );

  const stepTargetKb = (delta: number) => {
    const parsed = Number(targetKbInput);
    const current = Number.isFinite(parsed) && targetKbInput.trim() !== '' ? parsed : targetKb;
    const clamped = Math.max(MIN_TARGET_KB, Math.min(MAX_TARGET_KB, Math.round(current + delta)));
    setTargetKb(clamped);
    setTargetKbInput(String(clamped));
  };

  const commitDim = (
    raw: string,
    fallback: number,
    setNum: React.Dispatch<React.SetStateAction<number>>,
    setStr: React.Dispatch<React.SetStateAction<string>>,
  ) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setStr(String(fallback));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setStr(String(fallback));
      return;
    }
    const clamped = Math.max(MIN_DIM, Math.min(MAX_DIM, Math.round(parsed)));
    setNum(clamped);
    setStr(String(clamped));
  };

  const stepDim = (
    raw: string,
    fallback: number,
    delta: number,
    setNum: React.Dispatch<React.SetStateAction<number>>,
    setStr: React.Dispatch<React.SetStateAction<string>>,
  ) => {
    const parsed = Number(raw);
    const current = Number.isFinite(parsed) && raw.trim() !== '' ? parsed : fallback;
    const clamped = Math.max(MIN_DIM, Math.min(MAX_DIM, Math.round(current + delta)));
    setNum(clamped);
    setStr(String(clamped));
  };

  const isSourceJpeg = Boolean(
    sourceFile &&
      (sourceFile.type === 'image/jpeg' ||
        sourceFile.type === 'image/jpg' ||
        /\.jpe?g$/i.test(sourceFile.name)),
  );
  const canPreserveExif = isSourceJpeg && format === 'image/jpeg';
  const effectiveStripExif = canPreserveExif ? stripExif : true;

  useEffect(() => {
    if (!activeImage) return;
    if (lastLoadedImageIdRef.current === activeImage.id) return;
    lastLoadedImageIdRef.current = activeImage.id;
    void loadFile(activeImage.file);
  }, [activeImage, loadFile]);

  useEffect(() => {
    if (!loadedImg) return;
    let cancelled = false;
    setEncoding(true);

    const timer = window.setTimeout(async () => {
      try {
        const isSourcePng =
          Boolean(sourceFile) &&
          (sourceFile!.type === 'image/png' || sourceFile!.name.toLowerCase().endsWith('.png'));
        const canKeepOriginalPng =
          isSourcePng &&
          format === 'image/png' &&
          !resizeEnabled &&
          Boolean(sourceBuffer) &&
          (!effectiveStripExif || !pngHasMetadata(sourceBuffer!));

        if (targetSizeEnabled) {
          const clampedKb = Math.max(MIN_TARGET_KB, Math.min(MAX_TARGET_KB, targetKb));
          const targetBytes = clampedKb * 1024;
          const result = await reencodeToTargetSize(loadedImg, {
            mimeType: format,
            targetBytes,
            allowAutoResize,
            maxWidth: resizeEnabled ? maxWidth : undefined,
            maxHeight: resizeEnabled ? maxHeight : undefined,
            preserveExifFrom: !effectiveStripExif ? sourceBuffer : null,
          });
          if (cancelled) return;
          const keepOrig =
            canKeepOriginalPng &&
            Boolean(sourceFile) &&
            !result.downscaled &&
            result.width === loadedImg.naturalWidth &&
            result.height === loadedImg.naturalHeight &&
            result.blob.size > sourceFile!.size;
          const finalBlob: Blob = keepOrig ? sourceFile! : result.blob;
          const nextUrl = URL.createObjectURL(finalBlob);
          setCompressedUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextUrl;
          });
          setCompressedBlob(finalBlob);
          setCompressedDims({ width: result.width, height: result.height });
          setKeptOriginal(keepOrig);
          setTargetMeta({
            quality: keepOrig ? 1 : result.quality,
            metTarget: keepOrig ? sourceFile!.size <= targetBytes : result.metTarget,
            downscaled: keepOrig ? false : result.downscaled,
          });
        } else {
          const result = await reencodeImage(loadedImg, {
            mimeType: format,
            quality: quality / 100,
            maxWidth: resizeEnabled ? maxWidth : undefined,
            maxHeight: resizeEnabled ? maxHeight : undefined,
            preserveExifFrom: !effectiveStripExif ? sourceBuffer : null,
          });
          if (cancelled) return;
          const keepOrig =
            canKeepOriginalPng &&
            Boolean(sourceFile) &&
            result.width === loadedImg.naturalWidth &&
            result.height === loadedImg.naturalHeight &&
            result.blob.size > sourceFile!.size;
          const finalBlob: Blob = keepOrig ? sourceFile! : result.blob;
          const nextUrl = URL.createObjectURL(finalBlob);
          setCompressedUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextUrl;
          });
          setCompressedBlob(finalBlob);
          setCompressedDims({ width: result.width, height: result.height });
          setKeptOriginal(keepOrig);
          setTargetMeta(null);
        }
      } catch {
        if (!cancelled) {
          clearCompressedOutput();
          showToast(t.common.errorLoadImage, 'error');
        }
      } finally {
        if (!cancelled) setEncoding(false);
      }
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    loadedImg,
    sourceFile,
    format,
    quality,
    targetSizeEnabled,
    targetKb,
    allowAutoResize,
    resizeEnabled,
    maxWidth,
    maxHeight,
    effectiveStripExif,
    sourceBuffer,
    clearCompressedOutput,
    showToast,
    t.common.errorLoadImage,
  ]);

  const updateSplitFromClientX = (clientX: number) => {
    const el = compareRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPercent(Math.max(2, Math.min(98, Math.round(pct))));
  };

  const handleClear = () => {
    lastLoadedImageIdRef.current = null;
    clearActiveImage();
    setOrigUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCompressedUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setSourceFile(null);
    setOutputName('');
    setSourceBuffer(null);
    setLoadedImg(null);
    setOrigDims(null);
    setCompressedBlob(null);
    setCompressedDims(null);
    setTargetMeta(null);
    setKeptOriginal(false);
    resetCopied();
  };

  const currentExt = resolveActualMimeAndExt(format, compressedBlob?.type).ext;
  const autoQualityPct = targetMeta ? Math.round(targetMeta.quality * 100) : quality;
  const dimsChanged = Boolean(
    origDims &&
      compressedDims &&
      (compressedDims.width !== origDims.width || compressedDims.height !== origDims.height),
  );

  const handleDownload = () => {
    if (!compressedBlob || !sourceFile) return;
    const filename = sanitizeFinalFilename(outputName, currentExt, 'compressed-image');
    downloadBlob(compressedBlob, filename);
  };

  const handleCopy = async () => {
    if (!compressedBlob) return;
    try {
      await copyImageBlobToClipboard(compressedBlob);
      triggerCopied();
      showToast(t.common.copiedToClipboard, 'success');
    } catch {
      showToast(t.common.clipboardUnsupported, 'error');
    }
  };

  const deltaPct =
    sourceFile && compressedBlob ? formatDeltaPercent(sourceFile.size, compressedBlob.size) : '—';
  const saved = sourceFile && compressedBlob && compressedBlob.size <= sourceFile.size;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:px-6 md:py-8">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-4">
        <h1
          id="main-heading"
          tabIndex={-1}
          className="font-sans text-2xl font-semibold tracking-tight text-ink"
        >
          {t.compress.heading}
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
        <div className="pt-2 md:pt-4">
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
              disabled: loadingSample,
            }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 min-[860px]:grid-cols-[1fr_340px] min-[860px]:items-start">
          {/* Split-Screen Comparison Stage */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-hairline bg-surface">
            {/* Real-time Telemetry Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface-raised/60 px-4 py-2.5 font-mono text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-ink-muted">{formatBytes(sourceFile.size)}</span>
                <span className="text-ink-muted">→</span>
                <span className="font-semibold text-ink">
                  {compressedBlob ? formatBytes(compressedBlob.size) : '…'}
                </span>
                <span
                  className={[
                    'rounded-full border px-2 py-0.5 text-[11px] font-medium',
                    saved
                      ? 'border-clean-border bg-clean-bg text-clean'
                      : 'border-hairline-strong bg-surface text-ink-muted',
                  ].join(' ')}
                >
                  {encoding ? t.compress.encoding : deltaPct}
                </span>
                {dimsChanged && origDims && compressedDims && !encoding && (
                  <span className="text-ink-muted">
                    · {origDims.width}×{origDims.height} → {compressedDims.width}×
                    {compressedDims.height}
                  </span>
                )}
              </div>

              <span className="text-ink-muted">
                {compressedDims
                  ? `${compressedDims.width}×${compressedDims.height}px`
                  : origDims
                    ? `${origDims.width}×${origDims.height}px`
                    : ''}
              </span>
            </div>

            {/* Interactive Split Viewport */}
            <div className="nt-checkerboard flex max-h-[62vh] min-h-[280px] flex-1 items-center justify-center overflow-hidden p-4">
              {origUrl && (
                <div
                  ref={compareRef}
                  style={{ touchAction: 'pan-y' }}
                  onPointerDown={(e) => {
                    draggingSplitRef.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    updateSplitFromClientX(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if (draggingSplitRef.current) updateSplitFromClientX(e.clientX);
                  }}
                  onPointerUp={(e) => {
                    draggingSplitRef.current = false;
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  }}
                  onPointerCancel={() => {
                    draggingSplitRef.current = false;
                  }}
                  className="relative max-h-[calc(62vh-2rem)] max-w-full cursor-ew-resize select-none overflow-hidden rounded-lg border border-hairline-strong"
                >
                  {/* Base Layer: Compressed */}
                  <img
                    src={compressedUrl ?? origUrl}
                    alt="Compressed output preview"
                    draggable={false}
                    className="block max-h-[calc(62vh-2rem)] w-auto max-w-full object-contain"
                  />

                  {/* Top Clipped Layer: Original */}
                  <div
                    style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
                    className="pointer-events-none absolute inset-0"
                  >
                    <img
                      src={origUrl}
                      alt="Original input preview"
                      draggable={false}
                      className="block h-full w-full object-contain"
                    />
                  </div>

                  {/* Labels */}
                  <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-md border border-hairline-strong bg-surface/90 px-2 py-0.5 font-sans text-[11px] font-medium text-ink">
                    {t.compress.beforeLabel}
                  </span>
                  <span className="pointer-events-none absolute right-2.5 top-2.5 rounded-md border border-hairline-strong bg-surface/90 px-2 py-0.5 font-sans text-[11px] font-medium text-ink">
                    {t.compress.afterLabel}
                  </span>

                  {/* Divider & Handle */}
                  <div
                    role="slider"
                    tabIndex={0}
                    aria-label={t.compress.sliderAriaLabel}
                    aria-valuemin={2}
                    aria-valuemax={98}
                    aria-valuenow={splitPercent}
                    aria-valuetext={`${splitPercent}%`}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowLeft') {
                        e.preventDefault();
                        setSplitPercent((v) => Math.max(2, v - 5));
                      } else if (e.key === 'ArrowRight') {
                        e.preventDefault();
                        setSplitPercent((v) => Math.min(98, v + 5));
                      }
                    }}
                    style={{ left: `${splitPercent}%` }}
                    className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-ink"
                  >
                    <div className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-hairline-strong bg-surface text-ink shadow-sm">
                      <MoveHorizontal className="h-4 w-4" aria-hidden="true" />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Control Sidebar */}
          <aside className="flex flex-col justify-between gap-4 rounded-xl border border-hairline bg-surface p-4">
            <div className="flex flex-col gap-4">
              <div>
                <p className="font-sans text-xs font-medium text-ink-muted">
                  {t.compress.formatLabel}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {FORMAT_META.map((item) => {
                    const isUnsupported =
                      (item.mime === 'image/avif' && !avifSupported) ||
                      (item.mime === 'image/webp' && !webpSupported);
                    const active = format === item.mime;
                    return (
                      <button
                        key={item.mime}
                        type="button"
                        disabled={isUnsupported}
                        aria-pressed={active}
                        onClick={() => setFormat(item.mime)}
                        className={[
                          'flex items-center justify-between rounded-[10px] border px-3 py-2 font-sans text-xs font-medium transition-colors',
                          active
                            ? 'border-action bg-action text-action-ink'
                            : 'border-hairline-strong bg-canvas text-ink hover:bg-surface-raised',
                          isUnsupported ? 'cursor-not-allowed opacity-45' : '',
                        ].join(' ')}
                      >
                        <span>{item.label}</span>
                        {isUnsupported && (
                          <span className="text-[10px] text-ink-muted">
                            {t.compress.unsupportedTag}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-hairline pt-3">
                <RangeSlider
                  label={t.compress.qualityLabel}
                  value={targetSizeEnabled ? autoQualityPct : quality}
                  min={10}
                  max={100}
                  step={1}
                  unit="%"
                  displayValue={
                    targetSizeEnabled
                      ? encoding
                        ? `${t.compress.autoQualityPrefix} · …`
                        : `${t.compress.autoQualityPrefix} · ${autoQualityPct}%`
                      : undefined
                  }
                  disabled={targetSizeEnabled}
                  onChange={setQuality}
                />
                {format === 'image/png' && !targetSizeEnabled && (
                  <p className="mt-1 font-sans text-xs text-ink-muted">
                    {quality >= 100
                      ? t.compress.pngLosslessNote
                      : `${t.compress.pngIndexedNotePrefix}${qualityToPngColors(quality / 100)}${t.compress.pngIndexedNoteSuffix}`}
                  </p>
                )}
                {keptOriginal && !encoding && (
                  <p className="mt-1 font-sans text-xs text-clean">{t.compress.keptOriginalNote}</p>
                )}
              </div>

              <div className="border-t border-hairline pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={targetToggleId}
                    className="font-sans text-xs font-medium text-ink"
                  >
                    {t.compress.targetSizeToggle}
                  </label>
                  <input
                    id={targetToggleId}
                    type="checkbox"
                    checked={targetSizeEnabled}
                    onChange={(e) => setTargetSizeEnabled(e.target.checked)}
                    className="h-4 w-4 accent-action"
                  />
                </div>

                {targetSizeEnabled && (
                  <div className="mt-2.5 flex flex-col gap-2">
                    <p className="font-sans text-xs text-ink-muted">
                      {t.compress.targetSizeHelper}
                    </p>
                    <div className="flex items-center gap-2">
                      <label
                        htmlFor={targetKbId}
                        className="font-sans text-xs text-ink-muted"
                      >
                        {t.compress.targetSizeLabel}
                      </label>
                      <input
                        id={targetKbId}
                        type="text"
                        inputMode="numeric"
                        value={targetKbInput}
                        onChange={(e) => {
                          const next = e.target.value.replace(/[^\d]/g, '');
                          setTargetKbInput(next);
                          if (next !== '') {
                            const parsed = Number(next);
                            if (
                              Number.isFinite(parsed) &&
                              parsed >= MIN_TARGET_KB &&
                              parsed <= MAX_TARGET_KB
                            ) {
                              setTargetKb(Math.round(parsed));
                            }
                          }
                        }}
                        onBlur={() => commitTargetKb(targetKbInput)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitTargetKb(targetKbInput);
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            stepTargetKb(10);
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            stepTargetKb(-10);
                          }
                        }}
                        className="w-28 rounded-lg border border-hairline-strong bg-canvas px-2.5 py-1 font-mono text-xs text-ink"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={allowAutoResizeId}
                        className="font-sans text-xs text-ink-muted"
                      >
                        {t.compress.allowAutoResizeToggle}
                      </label>
                      <input
                        id={allowAutoResizeId}
                        type="checkbox"
                        checked={allowAutoResize}
                        onChange={(e) => setAllowAutoResize(e.target.checked)}
                        className="h-4 w-4 accent-action"
                      />
                    </div>
                    {targetMeta && !encoding && (
                      <p
                        className={[
                          'font-sans text-xs',
                          targetMeta.metTarget ? 'text-clean' : 'text-alert',
                        ].join(' ')}
                      >
                        {targetMeta.metTarget
                          ? `${t.compress.targetSizeMetPrefix} ${Math.round(targetMeta.quality * 100)}%${
                              targetMeta.downscaled && origDims && compressedDims
                                ? ` · ${origDims.width}×${origDims.height} → ${compressedDims.width}×${compressedDims.height}`
                                : ''
                            }`
                          : !allowAutoResize && compressedBlob
                            ? `${t.compress.targetSizeUnmetNoResizePrefix} ${formatBytes(compressedBlob.size)} ${t.compress.targetSizeUnmetNoResizeMiddle} ${targetKb} KB`
                            : `${t.compress.targetSizeUnmet}${
                                compressedBlob ? ` (${formatBytes(compressedBlob.size)})` : ''
                              }${
                                targetMeta.downscaled && origDims && compressedDims
                                  ? ` · ${origDims.width}×${origDims.height} → ${compressedDims.width}×${compressedDims.height}`
                                  : ''
                              }`}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="border-t border-hairline pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={resizeId}
                    className="font-sans text-xs font-medium text-ink"
                  >
                    {t.compress.resizeToggle}
                  </label>
                  <input
                    id={resizeId}
                    type="checkbox"
                    checked={resizeEnabled}
                    onChange={(e) => setResizeEnabled(e.target.checked)}
                    className="h-4 w-4 accent-action"
                  />
                </div>

                {resizeEnabled && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <div>
                      <label
                        htmlFor={maxWId}
                        className="block font-sans text-[11px] text-ink-muted"
                      >
                        {t.compress.maxWidth}
                      </label>
                      <input
                        id={maxWId}
                        type="text"
                        inputMode="numeric"
                        value={maxWidthInput}
                        onChange={(e) => {
                          const next = e.target.value.replace(/[^\d]/g, '');
                          setMaxWidthInput(next);
                          if (next !== '') {
                            const parsed = Number(next);
                            if (Number.isFinite(parsed) && parsed >= MIN_DIM && parsed <= MAX_DIM) {
                              setMaxWidth(Math.round(parsed));
                            }
                          }
                        }}
                        onBlur={() => commitDim(maxWidthInput, maxWidth, setMaxWidth, setMaxWidthInput)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitDim(maxWidthInput, maxWidth, setMaxWidth, setMaxWidthInput);
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            stepDim(maxWidthInput, maxWidth, 10, setMaxWidth, setMaxWidthInput);
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            stepDim(maxWidthInput, maxWidth, -10, setMaxWidth, setMaxWidthInput);
                          }
                        }}
                        className="mt-1 w-full rounded-lg border border-hairline-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={maxHId}
                        className="block font-sans text-[11px] text-ink-muted"
                      >
                        {t.compress.maxHeight}
                      </label>
                      <input
                        id={maxHId}
                        type="text"
                        inputMode="numeric"
                        value={maxHeightInput}
                        onChange={(e) => {
                          const next = e.target.value.replace(/[^\d]/g, '');
                          setMaxHeightInput(next);
                          if (next !== '') {
                            const parsed = Number(next);
                            if (Number.isFinite(parsed) && parsed >= MIN_DIM && parsed <= MAX_DIM) {
                              setMaxHeight(Math.round(parsed));
                            }
                          }
                        }}
                        onBlur={() =>
                          commitDim(maxHeightInput, maxHeight, setMaxHeight, setMaxHeightInput)
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitDim(maxHeightInput, maxHeight, setMaxHeight, setMaxHeightInput);
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            stepDim(maxHeightInput, maxHeight, 10, setMaxHeight, setMaxHeightInput);
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            stepDim(maxHeightInput, maxHeight, -10, setMaxHeight, setMaxHeightInput);
                          }
                        }}
                        className="mt-1 w-full rounded-lg border border-hairline-strong bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-hairline pt-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={stripExifId}
                    className="font-sans text-xs font-medium text-ink"
                  >
                    {t.compress.stripExifToggle}
                  </label>
                  <input
                    id={stripExifId}
                    type="checkbox"
                    checked={effectiveStripExif}
                    disabled={!canPreserveExif}
                    onChange={(e) => setStripExif(e.target.checked)}
                    className="h-4 w-4 accent-action disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
                <p className="mt-1 font-sans text-xs text-ink-muted">
                  {canPreserveExif ? t.compress.stripExifNote : t.compress.stripExifJpegOnlyNote}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <FilenameInput
                value={outputName}
                onChange={setOutputName}
                extension={currentExt}
                disabled={!compressedBlob || encoding}
              />
              <button
                type="button"
                disabled={!compressedBlob || encoding}
                onClick={handleDownload}
                className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-action px-4 py-2.5 font-sans text-xs font-semibold text-action-ink transition-colors hover:bg-action-hover disabled:opacity-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {t.compress.downloadCompressed}
              </button>
              <button
                type="button"
                disabled={!compressedBlob || encoding}
                onClick={() => void handleCopy()}
                className={[
                  'flex w-full items-center justify-center gap-2 rounded-[10px] border px-4 py-2 font-sans text-xs font-medium transition-colors disabled:opacity-50',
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
          </aside>
        </div>
      )}

      <ToolGuide guide={t.guides.compress} />
    </div>
  );
};
