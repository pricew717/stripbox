# StripBox

Local, client-side privacy workbench for image and PDF sanitization. Everything runs in browser memory with zero backend uploads.

Live app: https://stripbox.vercel.app

![StripBox EXIF Scrubber](docs/preview-exif.png)

| Home Workbench | Visual Redaction (Dark Mode) |
| --- | --- |
| ![StripBox Home](docs/preview-home.png) | ![StripBox Redaction Dark Mode](docs/preview-redact-dark.png) |

## Modules

- **EXIF & Metadata Scrubber (`/exif`):** Inspects JPEG, PNG, WebP, TIFF, and AVIF files for GPS coordinates, device identifiers, timestamps, software tags, and XMP/IPTC records, then strips them cleanly via Canvas re-encoding.
- **Permanent Visual Redaction (`/redact`):** Bakes solid bars, pixel mosaic, or Gaussian blur directly into image pixels with undo/redo support and automatic EXIF removal on export. **Use solid bars for irreversible text/number redaction** (reserve mosaic/blur for faces or backgrounds, since blurred or pixelated text can be vulnerable to de-pixelation attacks).
- **Image Compressor & Converter (`/compress`):** Converts and resizes images locally to WebP, JPEG, PNG, or AVIF with live split comparison, client-side lossy PNG compression via color quantization (`16–256` indexed colors, or lossless at `100%`), and an optional **Target file size (KB)** mode that binary-searches quality (with gentle downscaling fallback) to hit exact upload limits.
- **Local PDF Sanitizer & Merger (`/pdf`):** Removes `/Info` dictionary entries and embedded XMP metadata streams, lets you merge, reorder, rotate, or delete pages locally, and provides an above-the-fold `Export clean PDF` action bar.
- **Streamer-Safe Blur:** Detected metadata values on `/exif` and `/pdf` are blurred by default with a `Reveal values` toggle to avoid accidental leaks while screen-sharing.
- **Workflow UX:** Includes 1-click offline sample images on `/exif` and `/redact`, 2-second inline `Copied!` feedback on image copy actions, a light/dark theme toggle, and plain-English usage guides on each tool page.

## Verify Local-Only Operation

1. Open browser DevTools (`F12`) -> **Network**, process a file in any tool, and confirm zero data leaves the browser.
2. Disconnect from the internet or enable Airplane Mode — all 4 modules run offline once loaded.

## Local Development

```bash
npm install
npm run dev
```

To run the test suite and create a production build:

```bash
npm test
npm run build
```

## License

MIT
