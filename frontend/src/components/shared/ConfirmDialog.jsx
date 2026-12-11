import { useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';

function ConfirmDialogBody({
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  confirmVariant,
  requireReason,
  reasonLabel,
  reasonPlaceholder,
  loading,
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const handleConfirm = () => {
    if (requireReason && !reason.trim()) {
      setError('Please enter a reason to continue.');
      return;
    }
    onConfirm?.(reason.trim());
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant={confirmVariant} onClick={handleConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm text-main">{message}</p>
      {requireReason && (
        <div className="mt-3">
          <label className="text-xs font-medium text-main block mb-1">
            {reasonLabel} <span className="text-danger">*</span>
          </label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (error) setError('');
            }}
            placeholder={reasonPlaceholder}
            className={`w-full rounded-lg border bg-surface px-3 py-2 text-sm text-main focus:outline-none focus:ring-2 focus:ring-accent/40 ${
              error ? 'border-danger' : 'border-border'
            }`}
          />
          {error && <p className="text-xs text-danger mt-1">{error}</p>}
        </div>
      )}
    </Modal>
  );
}

export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed?',
  confirmLabel = 'Confirm',
  confirmVariant = 'primary',
  requireReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Enter reason (required for audit log)...',
  loading = false,
}) {
  if (!open) return null;
  return (
    <ConfirmDialogBody
      onClose={onClose}
      onConfirm={onConfirm}
      title={title}
      message={message}
      confirmLabel={confirmLabel}
      confirmVariant={confirmVariant}
      requireReason={requireReason}
      reasonLabel={reasonLabel}
      reasonPlaceholder={reasonPlaceholder}
      loading={loading}
    />
  );
}
