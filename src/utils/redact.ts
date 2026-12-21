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
  rx: number,
  ry: number,
  rw: number,
  rh: number,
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
    tmpCtx.drawImage(ctx.canvas, rx, ry, rw, rh, 0, 0, smallW, smallH);

    // Clear target rect first so semi-transparent pixelated blocks replace (not composite over) original pixels
    ctx.clearRect(rx, ry, rw, rh);
    const prevSmoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, smallW, smallH, rx, ry, rw, rh);
    ctx.imageSmoothingEnabled = prevSmoothing;
  } finally {
    disposeCanvas(tmp);
  }
}

function applyGaussianBlur(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  radius: number,
  scale: number,
): void {
  const safeRadius = Math.max(4, Math.round(radius));
  const scaledRadius = Math.max(1, safeRadius * scale);
  const pad = Math.max(4, Math.ceil(Math.min(120, scaledRadius * 3)));

  const cropX = Math.max(0, rx - pad);
  const cropY = Math.max(0, ry - pad);
  const cropRight = Math.min(canvasWidth, rx + rw + pad);
  const cropBottom = Math.min(canvasHeight, ry + rh + pad);
  const cropW = Math.max(1, cropRight - cropX);
  const cropH = Math.max(1, cropBottom - cropY);

  const paddedW = rw + pad * 2;
  const paddedH = rh + pad * 2;
  const destX = cropX - (rx - pad);
  const destY = cropY - (ry - pad);

  const padded = document.createElement('canvas');
  padded.width = paddedW;
  padded.height = paddedH;
  const paddedCtx = padded.getContext('2d');
  if (!paddedCtx) {
    disposeCanvas(padded);
    return;
  }

  const tmp = document.createElement('canvas');
  tmp.width = paddedW;
  tmp.height = paddedH;
  const tmpCtx = tmp.getContext('2d');
  if (!tmpCtx) {
    disposeCanvas(padded);
    disposeCanvas(tmp);
    return;
  }

  try {
    // Copy available pixels and replicate outer 1px borders into out-of-bounds padding so
    // blur kernels near image edges never sample transparent black.
    paddedCtx.drawImage(ctx.canvas, cropX, cropY, cropW, cropH, destX, destY, cropW, cropH);
    paddedCtx.imageSmoothingEnabled = false;
    if (destX > 0) {
      paddedCtx.drawImage(padded, destX, destY, 1, cropH, 0, destY, destX, cropH);
    }
    const rightStart = destX + cropW;
    if (rightStart < paddedW) {
      paddedCtx.drawImage(
        padded,
        rightStart - 1,
        destY,
        1,
        cropH,
        rightStart,
        destY,
        paddedW - rightStart,
        cropH,
      );
    }
    if (destY > 0) {
      paddedCtx.drawImage(padded, 0, destY, paddedW, 1, 0, 0, paddedW, destY);
    }
    const bottomStart = destY + cropH;
    if (bottomStart < paddedH) {
      paddedCtx.drawImage(
        padded,
        0,
        bottomStart - 1,
        paddedW,
        1,
        0,
        bottomStart,
        paddedW,
        paddedH - bottomStart,
      );
    }

    const supportsFilter = typeof tmpCtx.filter === 'string';
    if (supportsFilter) {
      tmpCtx.filter = `blur(${scaledRadius}px)`;
      tmpCtx.drawImage(padded, 0, 0);
      tmpCtx.filter = 'none';
    } else {
      // Fallback heavy multi-pass downscale/upscale blur when CanvasRenderingContext2D.filter is unavailable
      const downscale = Math.max(0.05, 1 / Math.max(4, scaledRadius * 0.6));
      const tiny = document.createElement('canvas');
      tiny.width = Math.max(1, Math.round(paddedW * downscale));
      tiny.height = Math.max(1, Math.round(paddedH * downscale));
      const tinyCtx = tiny.getContext('2d');
      if (tinyCtx) {
        tinyCtx.drawImage(padded, 0, 0, paddedW, paddedH, 0, 0, tiny.width, tiny.height);
        tmpCtx.imageSmoothingEnabled = true;
        tmpCtx.drawImage(tiny, 0, 0, tiny.width, tiny.height, 0, 0, tmp.width, tmp.height);
      }
      disposeCanvas(tiny);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    // Clear target rect first so blurred semi-transparent pixels replace (not composite over) original pixels
    ctx.clearRect(rx, ry, rw, rh);
    ctx.drawImage(tmp, pad, pad, rw, rh, rx, ry, rw, rh);
    ctx.restore();
  } finally {
    disposeCanvas(padded);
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

    const rx = Math.max(0, Math.min(canvasWidth - 1, Math.floor(dx)));
    const ry = Math.max(0, Math.min(canvasHeight - 1, Math.floor(dy)));
    const rw = Math.max(1, Math.min(canvasWidth - rx, Math.ceil(dx + dw) - rx));
    const rh = Math.max(1, Math.min(canvasHeight - ry, Math.ceil(dy + dh) - ry));

    if (region.mode === 'solid') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(rx, ry, rw, rh);
    } else if (region.mode === 'pixelate') {
      applyPixelate(ctx, sw, sh, rx, ry, rw, rh, region.intensity);
    } else {
      applyGaussianBlur(
        ctx,
        canvasWidth,
        canvasHeight,
        rx,
        ry,
        rw,
        rh,
        region.intensity,
        (scaleX + scaleY) / 2,
      );
    }

    if (isDraft) {
      ctx.save();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.strokeStyle = '#18181B';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(rx, ry, rw, rh);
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
