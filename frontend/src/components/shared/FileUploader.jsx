import { useState, useRef } from 'react';
import { LuUpload, LuCamera, LuFileText, LuTrash2, LuCircleAlert, LuCircleCheck, LuLoader } from 'react-icons/lu';
import { formatBytes } from '@/utils/formatters';
import { getAccessToken } from '@/services/apiClient';
import { fileService } from '@/services/fileService';
import Button from '@/components/ui/Button';

export default function FileUploader({
  files = [],
  onChange,
  accept = '.jpg,.jpeg,.png,.pdf',
  allowedExtensions = ['jpg', 'jpeg', 'png', 'pdf'],
  multiple = true,
  maxSizeMb = 10,
  allowCamera = false,
  ownerType = 'general',
  ownerId = 'unassigned',
  kind = 'other',
  uploadToServer = true,
  label = 'Upload Files',
  helperText = 'Accepted formats: JPG, JPEG, PNG, PDF (max 10 MB each)',
}) {
  const [dragOver, setDragOver] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef(null);
  const cameraRef = useRef(null);

  const readFileAsDataUrl = (file) =>
    new Promise((resolve) => {
      if (file.type.startsWith('image/') && file.size < 800 * 1024) {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      } else {
        resolve(URL.createObjectURL(file));
      }
    });

  const handleFiles = async (fileList) => {
    setErrorMsg('');
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;

    const shouldUpload = uploadToServer && Boolean(getAccessToken());
    if (shouldUpload) setUploading(true);

    const accepted = [];
    try {
      for (const file of incoming) {
        const ext = file.name.split('.').pop()?.toLowerCase() || '';
        if (!allowedExtensions.includes(ext)) {
          setErrorMsg(`Rejected "${file.name}": only ${allowedExtensions.map((e) => '.' + e).join(', ')} files are allowed.`);
          continue;
        }
        if (file.size > maxSizeMb * 1024 * 1024) {
          setErrorMsg(`Rejected "${file.name}": exceeds ${maxSizeMb} MB size limit.`);
          continue;
        }
        const dataUrl = await readFileAsDataUrl(file);

        if (shouldUpload) {
          try {
            const uploaded = await fileService.uploadFile({ file, ownerType, ownerId, kind });
            accepted.push({
              ...uploaded,
              dataUrl,
              progress: 100,
            });
          } catch (err) {
            setErrorMsg(err?.message || `Failed to upload "${file.name}".`);
          }
        } else {
          accepted.push({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            size: file.size,
            type: file.type || `application/${ext}`,
            uploadedAt: new Date().toISOString(),
            dataUrl,
            rawFile: file,
            progress: 100,
          });
        }
      }

      if (accepted.length) {
        onChange?.(multiple ? [...files, ...accepted] : [accepted[0]]);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = async (fileItem) => {
    if (fileItem.isServerFile && fileItem.id) {
      try {
        await fileService.deleteFile(fileItem.id);
      } catch {
        // Ignore if user lacks documents.financial or file already removed; detach from form list
      }
    }
    onChange?.(files.filter((x) => (x.id || x.name) !== (fileItem.id || fileItem.name)));
  };

  return (
    <div className="space-y-2">
      {label && <p className="text-xs font-medium text-main">{label}</p>}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`rounded-lg border-2 border-dashed p-5 text-center transition-colors ${
          dragOver ? 'border-accent bg-accent/5' : 'border-border bg-surface-alt/30'
        }`}
      >
        <LuUpload className="h-7 w-7 text-muted mx-auto mb-2" />
        <p className="text-xs sm:text-sm font-medium text-main">
          Drag and drop file{multiple ? 's' : ''} here, or browse
        </p>
        <p className="text-[11px] text-muted mt-0.5">{helperText}</p>
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          <Button type="button" variant="outline" size="sm" icon={uploading ? LuLoader : LuUpload} loading={uploading} onClick={() => inputRef.current?.click()}>
            {uploading ? 'Uploading...' : `Choose File${multiple ? 's' : ''}`}
          </Button>
          {allowCamera && (
            <Button type="button" variant="outline" size="sm" icon={LuCamera} onClick={() => cameraRef.current?.click()}>
              Take Photo
            </Button>
          )}
        </div>

        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        {allowCamera && (
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
        )}
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger">
          <LuCircleAlert className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {files.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
          {files.map((f) => (
            <li key={f.id || f.name} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                {f.dataUrl && String(f.type || '').startsWith('image/') ? (
                  <img src={f.dataUrl} alt={f.name} className="h-9 w-9 rounded object-cover border border-border shrink-0" />
                ) : (
                  <div className="h-9 w-9 rounded bg-surface-alt flex items-center justify-center border border-border shrink-0">
                    <LuFileText className="h-4 w-4 text-muted" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-medium text-main truncate">{f.name}</p>
                  <p className="text-[11px] text-muted flex items-center gap-1.5">
                    <span>{formatBytes(f.size)}</span>
                    <span className="inline-flex items-center gap-0.5 text-success">
                      <LuCircleCheck className="h-3 w-3" /> Ready
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRemove(f)}
                aria-label={`Remove ${f.name}`}
                className="text-muted hover:text-danger p-1 cursor-pointer"
              >
                <LuTrash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
