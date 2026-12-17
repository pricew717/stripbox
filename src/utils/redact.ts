import { disposeCanvas } from './canvas';
import { buildOutputFilename } from './format';

export type RedactionMode = 'solid' | 'pixelate' | 'blur';

export interface RedactionRegion {
  id: string;
  mode: RedactionMode;
  x: number;
  y: number;
  width: number;
  height: number;
  intensity: number; // block size for pixelate (px), radius for blur (px), unused for solid
}

function applyPixelate(
  ctx: CanvasRenderingContext2D,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  blockSize: number,
): void {
  const safeBlock = Math.max(4, Math.round(blockSize));
  const smallW = Math.max(1, Math.round(sw / safeBlock));
  const smallH = Math.max(1, Math.round(sh / safeBlock));

  const tmp = document.createElement('canvas');
  tmp.width = smallW;
  tmp.height = smallH;
  const tmpCtx = tmp.getContext('2d');
  if (!tmpCtx) {
    disposeCanvas(tmp);
    return;
  }

  try {
    tmpCtx.imageSmoothingEnabled = true;
    tmpCtx.drawImage(ctx.canvas, dx, dy, dw, dh, 0, 0, smallW, smallH);

    const prevSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, smallW, smallH, dx, dy, dw, dh);
    ctx.imageSmoothingEnabled = prevSmoothing;
  } finally {
    disposeCanvas(tmp);
  }
}

function applyGaussianBlur(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  radius: number,
  scale: number,
): void {
  const safeRadius = Math.max(4, Math.round(radius));
  const scaledRadius = Math.max(1, safeRadius * scale);
  const pad = Math.max(2, Math.ceil(Math.min(80, safeRadius * 2) * scale));

  const cropX = Math.max(0, Math.floor(dx - pad));
  const cropY = Math.max(0, Math.floor(dy - pad));
  const cropRight = Math.min(canvasWidth, Math.ceil(dx + dw + pad));
  const cropBottom = Math.min(canvasHeight, Math.ceil(dy + dh + pad));
  const cropW = Math.max(1, cropRight - cropX);
  const cropH = Math.max(1, cropBottom - cropY);

  const tmp = document.createElement('canvas');
  tmp.width = cropW;
  tmp.height = cropH;
  const tmpCtx = tmp.getContext('2d');
  if (!tmpCtx) {
    disposeCanvas(tmp);
    return;
  }

  try {
    const supportsFilter = typeof tmpCtx.filter === 'string';
    if (supportsFilter) {
      tmpCtx.filter = `blur(${scaledRadius}px)`;
      tmpCtx.drawImage(ctx.canvas, cropX, cropY, cropW, cropH, 0, 0, tmp.width, tmp.height);
      tmpCtx.filter = 'none';
    } else {
      // Fallback heavy multi-pass downscale/upscale blur when CanvasRenderingContext2D.filter is unavailable
      const downscale = Math.max(0.05, 1 / Math.max(4, scaledRadius * 0.6));
      const tiny = document.createElement('canvas');
      tiny.width = Math.max(1, Math.round(cropW * downscale));
      tiny.height = Math.max(1, Math.round(cropH * downscale));
      const tinyCtx = tiny.getContext('2d');
      if (tinyCtx) {
        tinyCtx.drawImage(ctx.canvas, cropX, cropY, cropW, cropH, 0, 0, tiny.width, tiny.height);
        tmpCtx.imageSmoothingEnabled = true;
        tmpCtx.drawImage(tiny, 0, 0, tiny.width, tiny.height, 0, 0, tmp.width, tmp.height);
      }
      disposeCanvas(tiny);
    }

    const innerOffsetX = dx - cropX;
    const innerOffsetY = dy - cropY;

    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.clip();
    ctx.drawImage(tmp, innerOffsetX, innerOffsetY, dw, dh, dx, dy, dw, dh);
    ctx.restore();
  } finally {
    disposeCanvas(tmp);
  }
}

export function renderRedactedCanvas(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  regions: RedactionRegion[],
  canvasWidth: number,
  canvasHeight: number,
  draftRegion?: RedactionRegion | null,
  backgroundColor?: string,
): void {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  if (backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  }
  ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);

  const scaleX = canvasWidth / img.naturalWidth;
  const scaleY = canvasHeight / img.naturalHeight;

  const drawOne = (region: RedactionRegion, isDraft: boolean) => {
    const sx = Math.max(0, Math.min(img.naturalWidth, region.x));
    const sy = Math.max(0, Math.min(img.naturalHeight, region.y));
    const sw = Math.max(1, Math.min(img.naturalWidth - sx, region.width));
    const sh = Math.max(1, Math.min(img.naturalHeight - sy, region.height));

    const dx = sx * scaleX;
    const dy = sy * scaleY;
    const dw = Math.max(1, sw * scaleX);
    const dh = Math.max(1, sh * scaleY);

    if (region.mode === 'solid') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(dx, dy, dw, dh);
    } else if (region.mode === 'pixelate') {
      applyPixelate(ctx, sw, sh, dx, dy, dw, dh, region.intensity);
    } else {
      applyGaussianBlur(
        ctx,
        canvasWidth,
        canvasHeight,
        dx,
        dy,
        dw,
        dh,
        region.intensity,
        (scaleX + scaleY) / 2,
      );
    }

    if (isDraft) {
      ctx.save();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.strokeRect(dx, dy, dw, dh);
      ctx.strokeStyle = '#18181B';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(dx, dy, dw, dh);
      ctx.restore();
    }
  };

  for (const r of regions) {
    drawOne(r, false);
  }
  if (draftRegion && draftRegion.width >= 2 && draftRegion.height >= 2) {
    drawOne(draftRegion, true);
  }
}

export async function exportRedactedImage(
  img: HTMLImageElement,
  regions: RedactionRegion[],
  originalFilename: string,
  format: 'image/png' | 'image/jpeg',
): Promise<{ blob: Blob; filename: string }> {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    disposeCanvas(canvas);
    throw new Error('Canvas context unavailable for redaction export.');
  }

  try {
    renderRedactedCanvas(
      ctx,
      img,
      regions,
      canvas.width,
      canvas.height,
      null,
      format === 'image/jpeg' ? '#FFFFFF' : undefined,
    );

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('Failed to export redacted image.'))),
        format,
        format === 'image/jpeg' ? 0.95 : undefined,
      );
    });

    const ext = format === 'image/jpeg' ? 'jpg' : 'png';
    return {
      blob,
      filename: buildOutputFilename(originalFilename, 'redacted', ext),
    };
  } finally {
    disposeCanvas(canvas);
  }
}
