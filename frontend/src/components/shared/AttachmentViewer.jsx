import { useState } from 'react';
import { LuEye, LuDownload, LuFileText, LuTrash2 } from 'react-icons/lu';
import Button from '@/components/ui/Button';
import { formatBytes } from '@/utils/formatters';
import { openDocumentInNewTab } from '@/utils/documentViewer';
import { fileService } from '@/services/fileService';

export default function AttachmentViewer({ attachments = [], emptyText = 'No attachments uploaded.', onDelete, customGetUrl }) {
  const [busyId, setBusyId] = useState(null);

  if (!attachments.length) {
    return <p className="text-xs text-muted italic">{emptyText}</p>;
  }

  const resolveUrl = async (item) => {
    if (item.dataUrl) return item.dataUrl;
    if (customGetUrl && item.id) {
      setBusyId(item.id);
      try {
        const res = await customGetUrl(item);
        return res?.url || res?.absoluteUrl || null;
      } finally {
        setBusyId(null);
      }
    }
    if (item.isServerFile && item.id) {
      setBusyId(item.id);
      try {
        await fileService.getFile(item.id).catch(() => null);
        const res = await fileService.getFileSignedUrl(item.id);
        return res.absoluteUrl || res.url;
      } finally {
        setBusyId(null);
      }
    }
    return item.url || null;
  };

  const handleDownload = async (item) => {
    const url = await resolveUrl(item);
    if (!url) return;
    const link = document.createElement('a');
    link.href = url;
    link.download = item.name || item.originalName || 'attachment';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenInTab = async (att) => {
    const url = await resolveUrl(att);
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
                <Button size="xs" variant="outline" icon={LuEye} loading={busyId === att.id} onClick={() => handleOpenInTab(att)}>
                  View
                </Button>
                {hasSource && (
                  <Button size="xs" variant="ghost" icon={LuDownload} onClick={() => handleDownload(att)} aria-label="Download" />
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
