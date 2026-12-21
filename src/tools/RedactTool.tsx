import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ClipboardCopy,
  Download,
  Redo2,
  RefreshCw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Dropzone } from '../components/Dropzone';
import { FilenameInput } from '../components/FilenameInput';
import { RangeSlider } from '../components/RangeSlider';
import { ToolGuide } from '../components/ToolGuide';
import { useWorkbench } from '../context/WorkbenchContext';
import { useLocale } from '../locales/useLocale';
import { loadImageFromFile, validateImageFile } from '../utils/canvas';
import { createSampleImageFile } from '../utils/sampleImage';
import { useCopyFeedback } from '../utils/useCopyFeedback';
import {
  copyImageBlobToClipboard,
  downloadBlob,
  formatBytes,
  getDefaultOutputBaseName,
  sanitizeFinalFilename,
} from '../utils/format';
import {
  exportRedactedImage,
  renderRedactedCanvas,
  type RedactionMode,
  type RedactionRegion,
} from '../utils/redact';

export const RedactTool: React.FC = () => {
  const t = useLocale();
  const { activeImage, setActiveImage, clearActiveImage, redactState, setRedactState, showToast } =
    useWorkbench();

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  const { mode, pixelSize, blurRadius, exportFormat, outputName, regions, redoStack } = redactState;

  const setMode = useCallback(
    (nextMode: RedactionMode) => setRedactState((prev) => ({ ...prev, mode: nextMode })),
    [setRedactState],
  );
  const setPixelSize = useCallback(
    (nextSize: number) => setRedactState((prev) => ({ ...prev, pixelSize: nextSize })),
    [setRedactState],
  );
  const setBlurRadius = useCallback(
    (nextRadius: number) => setRedactState((prev) => ({ ...prev, blurRadius: nextRadius })),
    [setRedactState],
  );
  const setExportFormat = useCallback(
    (nextFormat: 'image/png' | 'image/jpeg') =>
      setRedactState((prev) => ({ ...prev, exportFormat: nextFormat })),
    [setRedactState],
  );
  const setOutputName = useCallback(
    (nextName: string) => setRedactState((prev) => ({ ...prev, outputName: nextName })),
    [setRedactState],
  );

  const [draftRegion, setDraftRegion] = useState<RedactionRegion | null>(null);
  const [busy, setBusy] = useState(false);
  const { copied, triggerCopied, resetCopied } = useCopyFeedback();

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const draftRegionRef = useRef<RedactionRegion | null>(null);
  const lastLoadedImageIdRef = useRef<number | null>(null);
  const sourceFileRef = useRef<File | null>(null);
  sourceFileRef.current = sourceFile;

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  const loadFile = useCallback(
    async (file: File, imageId: number) => {
      setBusy(true);
      try {
        const loaded = await loadImageFromFile(file);
        setObjectUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return loaded.objectUrl;
        });
        setSourceFile(file);
        setLoadedImg(loaded.img);
        setRedactState((prev) =>
          prev.imageId === imageId
            ? prev
            : {
                ...prev,
                imageId,
                regions: [],
                redoStack: [],
                outputName: getDefaultOutputBaseName(file.name, 'redacted'),
              },
        );
        activePointerIdRef.current = null;
        dragStartRef.current = null;
        draftRegionRef.current = null;
        setDraftRegion(null);
        resetCopied();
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
    [clearActiveImage, resetCopied, setRedactState, showToast, t.common.errorLoadImage],
  );

  useEffect(() => {
    if (!activeImage) return;
    if (lastLoadedImageIdRef.current === activeImage.id) return;
    lastLoadedImageIdRef.current = activeImage.id;
    void loadFile(activeImage.file, activeImage.id);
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

  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage || !loadedImg) return;

    const maxW = Math.max(1, stage.clientWidth - 32);
    const maxH = Math.max(1, Math.floor(window.innerHeight * 0.62) - 32);
    const ratio = Math.min(maxW / loadedImg.naturalWidth, maxH / loadedImg.naturalHeight, 1);

    const cssW = Math.max(1, Math.round(loadedImg.naturalWidth * ratio));
    const cssH = Math.max(1, Math.round(loadedImg.naturalHeight * ratio));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderRedactedCanvas(ctx, loadedImg, regions, canvas.width, canvas.height, draftRegion);
  }, [loadedImg, regions, draftRegion]);

  useEffect(() => {
    drawCanvas();
    const handleResize = () => drawCanvas();
    window.addEventListener('resize', handleResize);
    const stage = stageRef.current;
    let observer: ResizeObserver | null = null;
    if (stage && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => drawCanvas());
      observer.observe(stage);
    }
    return () => {
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [drawCanvas]);

  const handleUndo = useCallback(() => {
    setRedactState((prev) => {
      if (prev.regions.length === 0) return prev;
      const last = prev.regions[prev.regions.length - 1];
      return {
        ...prev,
        regions: prev.regions.slice(0, -1),
        redoStack: [...prev.redoStack, last],
      };
    });
  }, [setRedactState]);

  const handleRedo = useCallback(() => {
    setRedactState((prev) => {
      if (prev.redoStack.length === 0) return prev;
      const next = prev.redoStack[prev.redoStack.length - 1];
      return {
        ...prev,
        regions: [...prev.regions, next],
        redoStack: prev.redoStack.slice(0, -1),
      };
    });
  }, [setRedactState]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!loadedImg) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [loadedImg, handleUndo, handleRedo]);

  const clientToImageCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImg) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return {
      x: nx * loadedImg.naturalWidth,
      y: ny * loadedImg.naturalHeight,
    };
  };

  const currentIntensity = mode === 'pixelate' ? pixelSize : mode === 'blur' ? blurRadius : 0;

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (activePointerIdRef.current !== null) return;
    const pt = clientToImageCoords(e.clientX, e.clientY);
    if (!pt) return;
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = pt;
    const nextDraft: RedactionRegion = {
      id: 'draft',
      mode,
      x: pt.x,
      y: pt.y,
      width: 0,
      height: 0,
      intensity: currentIntensity,
    };
    draftRegionRef.current = nextDraft;
    setDraftRegion(nextDraft);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !dragStartRef.current) return;
    const pt = clientToImageCoords(e.clientX, e.clientY);
    if (!pt) return;
    const start = dragStartRef.current;
    const nextDraft: RedactionRegion = {
      id: 'draft',
      mode,
      x: Math.min(start.x, pt.x),
      y: Math.min(start.y, pt.y),
      width: Math.abs(pt.x - start.x),
      height: Math.abs(pt.y - start.y),
      intensity: currentIntensity,
    };
    draftRegionRef.current = nextDraft;
    setDraftRegion(nextDraft);
  };

  const cancelDraft = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    activePointerIdRef.current = null;
    dragStartRef.current = null;
    draftRegionRef.current = null;
    setDraftRegion(null);
  };

  const commitDraft = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !dragStartRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    activePointerIdRef.current = null;
    dragStartRef.current = null;
    const draft = draftRegionRef.current;
    draftRegionRef.current = null;
    setDraftRegion(null);

    if (draft && loadedImg) {
      const rect = e.currentTarget.getBoundingClientRect();
      const cssW = rect.width > 0 ? (draft.width / loadedImg.naturalWidth) * rect.width : 0;
      const cssH = rect.height > 0 ? (draft.height / loadedImg.naturalHeight) * rect.height : 0;
      if (cssW >= 4 && cssH >= 4 && draft.width >= 1 && draft.height >= 1) {
        const committed: RedactionRegion = {
          ...draft,
          id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        };
        setRedactState((prev) => ({
          ...prev,
          regions: [...prev.regions, committed],
          redoStack: [],
        }));
      }
    }
  };

  const handleDownload = async () => {
    if (!loadedImg || !sourceFile) return;
    setBusy(true);
    try {
      const { blob } = await exportRedactedImage(
        loadedImg,
        regions,
        sourceFile.name,
        exportFormat,
      );
      const ext = exportFormat === 'image/jpeg' ? 'jpg' : 'png';
      downloadBlob(blob, sanitizeFinalFilename(outputName, ext, 'redacted-image'));
    } catch {
      showToast(t.common.errorLoadImage, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!loadedImg || !sourceFile) return;
    setBusy(true);
    try {
      const { blob } = await exportRedactedImage(loadedImg, regions, sourceFile.name, 'image/png');
      await copyImageBlobToClipboard(blob);
      triggerCopied();
      showToast(t.common.copiedToClipboard, 'success');
    } catch {
      showToast(t.common.clipboardUnsupported, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleClearImage = () => {
    lastLoadedImageIdRef.current = null;
    clearActiveImage();
    setObjectUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setSourceFile(null);
    setLoadedImg(null);
    activePointerIdRef.current = null;
    dragStartRef.current = null;
    draftRegionRef.current = null;
    setDraftRegion(null);
    resetCopied();
  };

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
        <div>
          <h1
            id="main-heading"
            tabIndex={-1}
            className="font-sans text-2xl font-semibold tracking-tight text-ink"
          >
            {t.redact.heading}
          </h1>
          <p className="mt-1 font-sans text-sm text-ink-muted">{t.redact.pixelOverwriteNote}</p>
        </div>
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
              onClick={handleClearImage}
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
              disabled: busy,
            }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 min-[860px]:grid-cols-[1fr_320px] min-[860px]:items-start">
          {/* Canvas Stage */}
          <div className="flex flex-col overflow-hidden rounded-xl border border-hairline bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface-raised/60 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={regions.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface px-2.5 py-1 font-sans text-xs font-medium text-ink transition-colors hover:bg-surface-raised disabled:opacity-40"
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.redact.undo}
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={redoStack.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface px-2.5 py-1 font-sans text-xs font-medium text-ink transition-colors hover:bg-surface-raised disabled:opacity-40"
                >
                  <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.redact.redo}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setRedactState((prev) => ({ ...prev, regions: [], redoStack: [] }))
                  }
                  disabled={regions.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-surface px-2.5 py-1 font-sans text-xs font-medium text-ink-muted transition-colors hover:bg-surface-raised hover:text-ink disabled:opacity-40"
                >
                  {t.redact.clearAll}
                </button>
              </div>
              <span className="font-mono text-xs text-ink-muted">
                {loadedImg ? `${loadedImg.naturalWidth}×${loadedImg.naturalHeight}px` : ''} ·{' '}
                {formatBytes(sourceFile.size)}
              </span>
            </div>

            <div
              ref={stageRef}
              className="nt-checkerboard flex max-h-[62vh] min-h-[280px] flex-1 items-center justify-center overflow-hidden p-4"
            >
              <canvas
                ref={canvasRef}
                aria-label="Redaction drawing canvas"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={commitDraft}
                onPointerCancel={cancelDraft}
                style={{ touchAction: 'none' }}
                className="max-h-[calc(62vh-2rem)] max-w-full cursor-crosshair rounded-lg border border-hairline-strong object-contain"
              />
            </div>
          </div>

          {/* Right Control Sidebar */}
          <aside className="flex flex-col justify-between gap-4 rounded-xl border border-hairline bg-surface p-4">
            <div className="flex flex-col gap-4">
              <div>
                <p className="font-sans text-xs font-medium text-ink-muted">
                  {t.redact.modeLabel}
                </p>
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(['solid', 'pixelate', 'blur'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={mode === m}
                      onClick={() => setMode(m)}
                      className={[
                        'rounded-[10px] border px-2 py-2 font-sans text-xs font-medium transition-colors',
                        mode === m
                          ? 'border-action bg-action text-action-ink'
                          : 'border-hairline-strong bg-canvas text-ink-muted hover:text-ink',
                      ].join(' ')}
                    >
                      {t.redact.modes[m]}
                    </button>
                  ))}
                </div>
              </div>

              {mode === 'pixelate' && (
                <RangeSlider
                  label={t.redact.blockSize}
                  value={pixelSize}
                  min={6}
                  max={48}
                  step={2}
                  unit="px"
                  onChange={setPixelSize}
                />
              )}

              {mode === 'blur' && (
                <RangeSlider
                  label={t.redact.blurRadius}
                  value={blurRadius}
                  min={6}
                  max={40}
                  step={2}
                  unit="px"
                  onChange={setBlurRadius}
                />
              )}

              <div className="border-t border-hairline pt-3">
                <h2 className="font-sans text-xs font-medium text-ink-muted">
                  {t.redact.regionsTitle}{' '}
                  <span className="font-mono">({regions.length})</span>
                </h2>
                {regions.length === 0 ? (
                  <p className="mt-2 font-sans text-xs text-ink-muted">{t.redact.noRegions}</p>
                ) : (
                  <ul className="mt-2 flex max-h-44 flex-col gap-1.5 overflow-y-auto">
                    {regions.map((reg, idx) => (
                      <li
                        key={reg.id}
                        className="flex items-center justify-between rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 font-mono text-[11px]"
                      >
                        <span className="text-ink">
                          #{idx + 1} {reg.mode} · {Math.round(reg.width)}×{Math.round(reg.height)}
                        </span>
                        <button
                          type="button"
                          aria-label={`${t.redact.removeRegion} ${idx + 1}`}
                          onClick={() => {
                            setRedactState((prev) => ({
                              ...prev,
                              regions: prev.regions.filter((item) => item.id !== reg.id),
                              redoStack: [],
                            }));
                          }}
                          className="rounded p-0.5 text-ink-muted transition-colors hover:text-alert"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border-t border-hairline pt-3">
                <p className="font-sans text-xs font-medium text-ink-muted">
                  {t.redact.outputFormat}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    aria-pressed={exportFormat === 'image/png'}
                    onClick={() => setExportFormat('image/png')}
                    className={[
                      'rounded-[10px] border px-2.5 py-1.5 font-sans text-xs font-medium transition-colors',
                      exportFormat === 'image/png'
                        ? 'border-action bg-surface-raised text-ink'
                        : 'border-hairline-strong bg-canvas text-ink-muted hover:text-ink',
                    ].join(' ')}
                  >
                    {t.redact.formatPng}
                  </button>
                  <button
                    type="button"
                    aria-pressed={exportFormat === 'image/jpeg'}
                    onClick={() => setExportFormat('image/jpeg')}
                    className={[
                      'rounded-[10px] border px-2.5 py-1.5 font-sans text-xs font-medium transition-colors',
                      exportFormat === 'image/jpeg'
                        ? 'border-action bg-surface-raised text-ink'
                        : 'border-hairline-strong bg-canvas text-ink-muted hover:text-ink',
                    ].join(' ')}
                  >
                    {t.redact.formatJpeg}
                  </button>
                </div>
                <p className="mt-2 font-sans text-xs text-ink-muted">{t.redact.bakeNotice}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <FilenameInput
                value={outputName}
                onChange={setOutputName}
                extension={exportFormat === 'image/jpeg' ? 'jpg' : 'png'}
                disabled={busy}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDownload()}
                className="flex w-full items-center justify-center gap-2 rounded-[10px] bg-action px-4 py-2.5 font-sans text-xs font-semibold text-action-ink transition-colors hover:bg-action-hover disabled:opacity-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {t.redact.downloadRedacted}
              </button>
              <button
                type="button"
                disabled={busy}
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

      <ToolGuide guide={t.guides.redact} />
    </div>
  );
};
