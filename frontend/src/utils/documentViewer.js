import { formatBytes } from '@/utils/formatters';

function dataUrlToBlobUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return { url: null, mimeType: '' };
  if (!dataUrl.startsWith('data:')) return { url: dataUrl, mimeType: '' };

  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return { url: null, mimeType: '' };

  const header = dataUrl.slice(5, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const mimeType = header.split(';')[0] || 'application/octet-stream';
  const isBase64 = header.includes(';base64');

  try {
    let blob;
    if (isBase64) {
      const binary = atob(body);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      blob = new Blob([bytes], { type: mimeType });
    } else {
      const text = decodeURIComponent(body);
      blob = new Blob([text], { type: mimeType });
    }
    return { url: URL.createObjectURL(blob), mimeType };
  } catch {
    return { url: null, mimeType: '' };
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Open an uploaded document / screenshot / PDF in a centered, scroll-free new browser tab.
 */
export function openDocumentInNewTab({ dataUrl, fileName, size, sessionOnly } = {}) {
  const safeName = escapeHtml(fileName || 'Document');

  if (dataUrl) {
    const { url: targetUrl, mimeType } = dataUrlToBlobUrl(dataUrl);
    if (targetUrl) {
      const isPdf = mimeType.includes('pdf') || /\.pdf$/i.test(fileName || '');
      if (isPdf) {
        const pdfWin = window.open(targetUrl, '_blank');
        if (pdfWin) pdfWin.opener = null;
        return;
      }

      const viewerWin = window.open('', '_blank');
      if (!viewerWin) return;
      viewerWin.opener = null;

      viewerWin.document.write(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeName}</title>
    <style>
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #EEE9DF;
        font-family: system-ui, -apple-system, sans-serif;
      }
      .stage {
        width: 100vw;
        height: 100vh;
        padding: 20px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .preview-img {
        display: block;
        max-width: calc(100vw - 40px);
        max-height: calc(100vh - 40px);
        width: auto;
        height: auto;
        object-fit: contain;
        border-radius: 12px;
        box-shadow: 0 12px 32px rgba(27, 38, 50, 0.14);
      }
    </style>
  </head>
  <body>
    <div class="stage">
      <img class="preview-img" src="${escapeHtml(targetUrl)}" alt="${safeName}" />
    </div>
  </body>
</html>`);
      viewerWin.document.close();
      return;
    }
  }

  const infoWin = window.open('', '_blank');
  if (!infoWin) return;
  infoWin.opener = null;

  const safeSize = escapeHtml(formatBytes(size || 0));
  const note = sessionOnly
    ? 'Preview unavailable after browser reload (localStorage excludes large binary uploads).'
    : 'Document metadata verified. Binary preview is not attached for this seeded record.';

  infoWin.document.write(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeName}</title>
    <style>
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #EEE9DF;
        color: #1B2632;
        font-family: system-ui, -apple-system, sans-serif;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .card {
        background: #FAF8F4;
        border: 1px solid #C9C1B1;
        border-radius: 12px;
        max-width: 460px;
        width: calc(100% - 32px);
        padding: 28px;
        box-shadow: 0 10px 28px rgba(27, 38, 50, 0.08);
      }
      h1 { font-size: 18px; margin: 0 0 8px; word-break: break-word; }
      .meta { font-size: 13px; color: #5B6572; margin: 0 0 14px; }
      .note { font-size: 13px; line-height: 1.5; background: #F2EDE4; padding: 12px; border-radius: 8px; margin: 0; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${safeName}</h1>
      <p class="meta">Size: ${safeSize}</p>
      <p class="note">${escapeHtml(note)}</p>
    </div>
  </body>
</html>`);
  infoWin.document.close();
}
