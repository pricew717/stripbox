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
- **Image Compressor & Converter (`/compress`):** Converts and resizes images locally to WebP, JPEG, PNG, or AVIF with side-by-side comparison.
- **Local PDF Sanitizer & Merger (`/pdf`):** Removes `/Info` dictionary entries and embedded XMP metadata streams, and lets you merge, reorder, rotate, or delete pages locally.
- **Streamer-Safe Blur:** Detected metadata values on `/exif` and `/pdf` are blurred by default with a `REVEAL VALUES` toggle to avoid accidental leaks while screen-sharing.

## Verify Local-Only Operation

1. Open browser DevTools (`F12`) -> **Network**, process a file in any tool, and confirm zero data leaves the browser.
2. Disconnect from the internet or enable Airplane Mode — all 4 modules run offline once loaded.

## Local Development

```bash
npm install
npm run dev
```

To create a production build:

```bash
npm run build
```

## License

MIT
