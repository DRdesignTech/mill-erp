import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { LuEye, LuDownload, LuFileText, LuTrash2 } from 'react-icons/lu';
import Button from '@/components/ui/Button';
import { pushToast } from '@/store/actions';
import { formatBytes } from '@/utils/formatters';
import { openDocumentInNewTab } from '@/utils/documentViewer';
import { fileService } from '@/services/fileService';

export default function AttachmentViewer({ attachments = [], emptyText = 'No attachments uploaded.', onDelete, customGetUrl }) {
  const dispatch = useDispatch();
  const [busyAction, setBusyAction] = useState(null);

  if (!attachments.length) {
    return <p className="text-xs text-muted italic">{emptyText}</p>;
  }

  const resolveUrl = async (item, mode = 'view') => {
    if (item.dataUrl) return item.dataUrl;
    const key = `${mode}:${item.id}`;
    if (customGetUrl && item.id) {
      setBusyAction(key);
      try {
        const res = await customGetUrl(item);
        const resolved = res?.url || res?.absoluteUrl || null;
        if (!resolved) {
          dispatch(pushToast({ type: 'error', title: 'Attachment Error', message: 'Attachment URL not available.' }));
        }
        return resolved;
      } catch (err) {
        dispatch(
          pushToast({
            type: 'error',
            title: 'Attachment Not Found',
            message: err?.message || 'Attachment not found on server.',
          })
        );
        return null;
      } finally {
        setBusyAction(null);
      }
    }
    if (item.isServerFile && item.id) {
      setBusyAction(key);
      try {
        await fileService.getFile(item.id).catch(() => null);
        const res = await fileService.getFileSignedUrl(item.id);
        return res.absoluteUrl || res.url;
      } catch (err) {
        dispatch(
          pushToast({
            type: 'error',
            title: 'Attachment Not Found',
            message: err?.message || 'Attachment not found on server.',
          })
        );
        return null;
      } finally {
        setBusyAction(null);
      }
    }
    return item.url || null;
  };

  const handleDownload = async (item) => {
    const url = await resolveUrl(item, 'dl');
    if (!url) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = item.name || item.originalName || 'attachment';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenInTab = async (att) => {
    const url = await resolveUrl(att, 'view');
    if (!url) return;
    openDocumentInNewTab({
      dataUrl: url,
      fileName: att.name || att.originalName,
      size: att.size ?? att.sizeBytes,
      sessionOnly: att.sessionOnly,
    });
  };

  const gridClass =
    attachments.length === 1
      ? 'grid grid-cols-1 gap-3'
      : 'grid grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3';

  return (
    <div className={gridClass}>
      {attachments.map((att, idx) => {
        const name = att.name || att.originalName || 'attachment';
        const size = att.size ?? att.sizeBytes ?? 0;
        const mime = att.type || att.mimeType || '';
        const isImg = att.dataUrl && (String(mime).startsWith('image/') || name.match(/\.(png|jpe?g|svg)$/i));
        const hasSource = Boolean(att.dataUrl || att.url || customGetUrl || (att.isServerFile && att.id));
        return (
          <div key={att.id || idx} className="rounded-lg border border-border bg-surface p-2.5 flex flex-col gap-2.5 min-w-0">
            <div
              onClick={() => handleOpenInTab(att)}
              title="Open in new tab"
              className="h-32 rounded-md border border-border/60 bg-surface-alt/50 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-surface-alt/80 transition-colors"
            >
              {isImg ? (
                <img src={att.dataUrl} alt={name} className="h-full w-full object-contain" />
              ) : (
                <div className="text-center px-3 py-2 min-w-0 w-full">
                  <LuFileText className="h-8 w-8 text-muted mx-auto mb-1.5" />
                  <span className="text-[11px] font-medium text-muted block truncate">{name}</span>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-main truncate" title={name}>{name}</p>
                <p className="text-[10px] text-muted whitespace-nowrap">{formatBytes(size)}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Button size="xs" variant="outline" icon={LuEye} loading={busyAction === `view:${att.id}`} onClick={() => handleOpenInTab(att)}>
                  View
                </Button>
                {hasSource && (
                  <Button size="xs" variant="ghost" icon={LuDownload} loading={busyAction === `dl:${att.id}`} onClick={() => handleDownload(att)} aria-label="Download" />
                )}
                {onDelete && att.id && (att.isServerFile || customGetUrl) && (
                  <Button size="xs" variant="ghost" icon={LuTrash2} onClick={() => onDelete(att)} aria-label="Delete" />
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
