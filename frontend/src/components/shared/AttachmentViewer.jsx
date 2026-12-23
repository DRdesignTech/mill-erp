import { useState } from 'react';
import { LuEye, LuDownload, LuFileText, LuFileSpreadsheet, LuTrash2 } from 'react-icons/lu';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { formatBytes } from '@/utils/formatters';
import { openDocumentInNewTab } from '@/utils/documentViewer';
import { fileService } from '@/services/fileService';
import { resolveApiHostUrl } from '@/services/apiClient';
import { parseSpreadsheetPreview } from '@/utils/spreadsheetPreview';

function isSpreadsheetFile(name = '', mime = '') {
  const n = String(name).toLowerCase();
  const m = String(mime).toLowerCase();
  return (
    n.endsWith('.xlsx') ||
    n.endsWith('.csv') ||
    m.includes('spreadsheetml') ||
    m.includes('text/csv')
  );
}

export default function AttachmentViewer({
  attachments = [],
  emptyText = 'No attachments uploaded.',
  onDelete,
  customGetUrl,
}) {
  const [busyAction, setBusyAction] = useState(null); // { id, action: 'view' | 'download' }
  const [previewState, setPreviewState] = useState(null); // { attachment, url, preview, error, loading }

  if (!attachments.length) {
    return <p className="text-xs text-muted italic">{emptyText}</p>;
  }

  const resolveUrl = async (item, action = 'view') => {
    if (item.dataUrl) return item.dataUrl;
    if (customGetUrl && item.id) {
      setBusyAction({ id: item.id, action });
      try {
        const res = await customGetUrl(item);
        const raw = typeof res === 'string'
          ? res
          : action === 'download'
            ? res?.downloadUrl || res?.url || res?.absoluteUrl || res?.previewUrl || null
            : res?.previewUrl || res?.url || res?.absoluteUrl || res?.downloadUrl || null;
        if (!raw) return null;
        return raw.startsWith('/') ? resolveApiHostUrl(raw) : raw;
      } finally {
        setBusyAction(null);
      }
    }
    if (item.isServerFile && item.id) {
      setBusyAction({ id: item.id, action });
      try {
        await fileService.getFile(item.id).catch(() => null);
        const res = await fileService.getFileSignedUrl(item.id);
        return res.absoluteUrl || res.url;
      } finally {
        setBusyAction(null);
      }
    }
    return item.url || null;
  };

  const triggerBlobDownload = (blob, fileName) => {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(objectUrl);
  };

  const handleDownload = async (item, resolvedUrl = null) => {
    const fileName = item.name || item.originalName || 'attachment';
    let url = resolvedUrl;
    if (!url) {
      try {
        url = await resolveUrl(item, 'download');
      } catch (err) {
        setPreviewState({
          attachment: item,
          name: fileName,
          url: null,
          preview: null,
          error: err?.message || 'Unable to get download link for this file.',
          loading: false,
        });
        return;
      }
    }
    if (!url) return;

    if (item.id) setBusyAction({ id: item.id, action: 'download' });
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      triggerBlobDownload(blob, fileName);
    } catch {
      // Fallback if remote host blocks fetch/CORS
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('download', fileName);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      if (item.id) setBusyAction(null);
    }
  };

  const handleView = async (att) => {
    const name = att.name || att.originalName || 'attachment';
    const mime = att.type || att.mimeType || '';
    let url;
    try {
      url = await resolveUrl(att, 'view');
    } catch (err) {
      setPreviewState({
        attachment: att,
        name,
        url: null,
        preview: null,
        error: err?.message || 'Unable to get preview link for this file.',
        loading: false,
      });
      return;
    }
    if (!url) return;

    if (isSpreadsheetFile(name, mime)) {
      setPreviewState({ attachment: att, name, url, preview: null, error: null, loading: true });
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Unable to fetch file (${res.status})`);
        const blob = await res.blob();
        const fileObj = new File([blob], name, { type: mime || blob.type });
        const parsed = await parseSpreadsheetPreview(fileObj);
        setPreviewState({ attachment: att, name, url, preview: parsed, error: null, loading: false });
      } catch (err) {
        setPreviewState({
          attachment: att,
          name,
          url,
          preview: null,
          error: err?.message || 'Unable to preview spreadsheet contents.',
          loading: false,
        });
      }
      return;
    }

    const isPdf = name.toLowerCase().endsWith('.pdf') || mime.toLowerCase().includes('pdf');
    if (isPdf) {
      setPreviewState({ attachment: att, name, url, isPdf: true, isImage: false, preview: null, error: null, loading: false });
      return;
    }

    const isImage = String(mime).toLowerCase().startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name);
    if (isImage) {
      setPreviewState({ attachment: att, name, url, isPdf: false, isImage: true, preview: null, error: null, loading: false });
      return;
    }

    openDocumentInNewTab({
      dataUrl: url,
      fileName: name,
      size: att.size ?? att.sizeBytes,
      sessionOnly: att.sessionOnly,
    });
  };

  const gridClass =
    attachments.length === 1
      ? 'grid grid-cols-1 gap-3'
      : 'grid grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3';

  return (
    <>
      <div className={gridClass}>
        {attachments.map((att, idx) => {
          const name = att.name || att.originalName || 'attachment';
          const size = att.size ?? att.sizeBytes ?? 0;
          const mime = att.type || att.mimeType || '';
          const isImg =
            att.dataUrl && (String(mime).startsWith('image/') || name.match(/\.(png|jpe?g|svg)$/i));
          const isSheet = isSpreadsheetFile(name, mime);
          const hasSource = Boolean(
            att.dataUrl || att.url || customGetUrl || (att.isServerFile && att.id)
          );
          return (
            <div
              key={att.id || idx}
              className="rounded-lg border border-border bg-surface p-2.5 flex flex-col gap-2.5 min-w-0"
            >
              <div
                onClick={() => handleView(att)}
                title={isSheet ? 'Preview spreadsheet data' : 'Open in new tab'}
                className="h-32 rounded-md border border-border/60 bg-surface-alt/50 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-surface-alt/80 transition-colors"
              >
                {isImg ? (
                  <img src={att.dataUrl} alt={name} className="h-full w-full object-contain" />
                ) : (
                  <div className="text-center px-3 py-2 min-w-0 w-full">
                    {isSheet ? (
                      <LuFileSpreadsheet className="h-8 w-8 text-accent mx-auto mb-1.5" />
                    ) : (
                      <LuFileText className="h-8 w-8 text-muted mx-auto mb-1.5" />
                    )}
                    <span className="text-[11px] font-medium text-muted block truncate">{name}</span>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-main truncate" title={name}>
                    {name}
                  </p>
                  <p className="text-[10px] text-muted whitespace-nowrap">{formatBytes(size)}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    size="xs"
                    variant="outline"
                    icon={LuEye}
                    loading={busyAction?.id === att.id && busyAction?.action === 'view'}
                    onClick={() => handleView(att)}
                  >
                    View
                  </Button>
                  {hasSource && (
                    <Button
                      size="xs"
                      variant="ghost"
                      icon={LuDownload}
                      loading={busyAction?.id === att.id && busyAction?.action === 'download'}
                      onClick={() => handleDownload(att)}
                      aria-label="Download"
                      title="Download file"
                    />
                  )}
                  {onDelete && att.id && (att.isServerFile || customGetUrl) && (
                    <Button
                      size="xs"
                      variant="ghost"
                      icon={LuTrash2}
                      onClick={() => onDelete(att)}
                      aria-label="Delete"
                    />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        open={Boolean(previewState)}
        onClose={() => setPreviewState(null)}
        title={previewState?.name || 'Document Preview'}
        size="xl"
      >
        {previewState && (
          <div className="space-y-3">
            {previewState.loading && (
              <p className="text-xs text-muted py-6 text-center">Loading document...</p>
            )}

            {previewState.error && (
              <div className="rounded-lg border border-danger/40 bg-danger-soft p-3 text-xs text-danger">
                {previewState.error}
              </div>
            )}

            {previewState.isPdf && previewState.url && (
              <iframe
                src={previewState.url}
                title={previewState.name}
                className="w-full h-[70vh] rounded-lg border border-border bg-white"
              />
            )}

            {previewState.isImage && previewState.url && (
              <div className="flex items-center justify-center rounded-lg border border-border bg-surface-alt/40 p-3 min-h-[240px] max-h-[72vh] overflow-auto">
                <img
                  src={previewState.url}
                  alt={previewState.name}
                  className="max-h-[68vh] w-auto max-w-full object-contain rounded"
                />
              </div>
            )}

            {previewState.preview && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-alt/50 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      Format: <strong>{previewState.preview.format}</strong>
                    </span>
                    <span>
                      Sheets: <strong>{previewState.preview.sheetNames?.join(', ') || '—'}</strong>
                    </span>
                    <span>
                      Columns: <strong>{previewState.preview.headers?.length || 0}</strong>
                    </span>
                    <span>
                      Rows: <strong>{previewState.preview.totalDataRows ?? 0}</strong>
                    </span>
                  </div>
                  <Button
                    size="xs"
                    icon={LuDownload}
                    onClick={() => handleDownload(previewState.attachment, previewState.url)}
                  >
                    Download File
                  </Button>
                </div>

                {previewState.preview.sampleRows?.length > 0 ? (
                  <div className="max-h-[60vh] overflow-auto rounded-lg border border-border bg-surface">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 z-10 bg-surface-alt">
                        <tr className="border-b border-border">
                          <th className="px-2.5 py-2 text-[10px] font-bold uppercase text-muted whitespace-nowrap">
                            #
                          </th>
                          {previewState.preview.headers.map((h, ci) => (
                            <th
                              key={ci}
                              className="px-2.5 py-2 text-[10px] font-bold uppercase text-muted whitespace-nowrap"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {previewState.preview.sampleRows.map((row, ri) => (
                          <tr key={ri} className="hover:bg-surface-alt/30">
                            <td className="px-2.5 py-1.5 text-muted tabular-nums-slashed">
                              {ri + 1}
                            </td>
                            {row.map((val, ci) => (
                              <td key={ci} className="px-2.5 py-1.5 whitespace-nowrap text-main">
                                {val || '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-muted py-4 text-center">
                    No data rows found in this spreadsheet.
                  </p>
                )}
              </>
            )}

            <div className="flex justify-end gap-2 pt-1">
              {previewState.isPdf && previewState.url && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => window.open(previewState.url, '_blank', 'noopener,noreferrer')}
                >
                  Open in New Tab
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setPreviewState(null)}>
                Close
              </Button>
              <Button
                size="sm"
                icon={LuDownload}
                onClick={() => handleDownload(previewState.attachment, previewState.url)}
              >
                Download
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
