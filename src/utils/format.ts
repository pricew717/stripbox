export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatDeltaPercent(originalBytes: number, nextBytes: number): string {
  if (originalBytes <= 0) return '0.0%';
  const pct = ((nextBytes - originalBytes) / originalBytes) * 100;
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

export function formatGpsCoordinates(lat: number, lon: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lonDir = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}° ${latDir}, ${Math.abs(lon).toFixed(5)}° ${lonDir}`;
}

export function getDefaultOutputBaseName(originalName: string, suffix: string): string {
  const dotIdx = originalName.lastIndexOf('.');
  const rawBase = (dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName).normalize('NFC');
  const cleanBase =
    rawBase
      .replace(/[_\s]+/g, '-')
      .replace(/[^\p{L}\p{N}\p{M}-]/gu, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'file';
  return `${cleanBase}-${suffix}`;
}

export function sanitizeFinalFilename(
  userBaseName: string,
  ext: string,
  fallbackBase = 'output',
): string {
  const cleanExt = ext.replace(/^\./, '').toLowerCase() || 'bin';
  let base = userBaseName
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '')
    .trim()
    .replace(/\s+/g, '-');

  const extSuffix = `.${cleanExt}`;
  if (base.toLowerCase().endsWith(extSuffix)) {
    base = base.slice(0, -extSuffix.length);
  }
  base = base.replace(/^[.\-]+|[.\-]+$/g, '');
  if (base.length > 120) {
    base = base.slice(0, 120).replace(/[.\-]+$/g, '');
  }

  const finalBase = base || fallbackBase;
  return `${finalBase}.${cleanExt}`;
}

export function buildOutputFilename(originalName: string, suffix: string, ext?: string): string {
  const dotIdx = originalName.lastIndexOf('.');
  const rawExt = dotIdx > 0 ? originalName.slice(dotIdx + 1).toLowerCase() : 'png';
  const finalExt = (ext ?? rawExt).replace(/^\./, '').toLowerCase();
  return `${getDefaultOutputBaseName(originalName, suffix)}.${finalExt}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

export async function copyImageBlobToClipboard(blob: Blob): Promise<void> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('Clipboard image API unavailable.');
  }

  let pngBlob = blob;
  if (blob.type !== 'image/png') {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode image for clipboard.'));
        el.src = objectUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable.');
      ctx.drawImage(img, 0, 0);
      pngBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error('PNG conversion failed.'))),
          'image/png',
        );
      });
      canvas.width = 0;
      canvas.height = 0;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
}
