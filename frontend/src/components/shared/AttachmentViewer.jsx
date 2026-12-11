import { LuEye, LuDownload, LuFileText } from 'react-icons/lu';
import Button from '@/components/ui/Button';
import { formatBytes } from '@/utils/formatters';
import { openDocumentInNewTab } from '@/utils/documentViewer';

export default function AttachmentViewer({ attachments = [], emptyText = 'No attachments uploaded.' }) {
  if (!attachments.length) {
    return <p className="text-xs text-muted italic">{emptyText}</p>;
  }

  const handleDownload = (item) => {
    if (!item.dataUrl) return;
    const link = document.createElement('a');
    link.href = item.dataUrl;
    link.download = item.name || 'attachment';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenInTab = (att) => {
    openDocumentInNewTab({
      dataUrl: att.dataUrl,
      fileName: att.name,
      size: att.size,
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
        const isImg = att.dataUrl && (String(att.type || '').startsWith('image/') || att.name?.match(/\.(png|jpe?g|svg)$/i));
        return (
          <div key={att.id || idx} className="rounded-lg border border-border bg-surface p-2.5 flex flex-col gap-2.5 min-w-0">
            <div
              onClick={() => handleOpenInTab(att)}
              title="Open in new tab"
              className="h-32 rounded-md border border-border/60 bg-surface-alt/50 flex items-center justify-center overflow-hidden cursor-pointer hover:bg-surface-alt/80 transition-colors"
            >
              {isImg ? (
                <img src={att.dataUrl} alt={att.name} className="h-full w-full object-contain" />
              ) : (
                <div className="text-center px-3 py-2 min-w-0 w-full">
                  <LuFileText className="h-8 w-8 text-muted mx-auto mb-1.5" />
                  <span className="text-[11px] font-medium text-muted block truncate">{att.name}</span>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-main truncate" title={att.name}>{att.name}</p>
                <p className="text-[10px] text-muted whitespace-nowrap">{formatBytes(att.size)}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Button size="xs" variant="outline" icon={LuEye} onClick={() => handleOpenInTab(att)}>
                  View
                </Button>
                {att.dataUrl && (
                  <Button size="xs" variant="ghost" icon={LuDownload} onClick={() => handleDownload(att)} aria-label="Download" />
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
