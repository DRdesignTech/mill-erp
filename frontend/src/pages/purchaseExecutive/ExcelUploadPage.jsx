import { useState, useEffect, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuFileSpreadsheet, LuArrowRight, LuDownload, LuRefreshCw, LuCircleCheck, LuCircleAlert } from 'react-icons/lu';
import { vendorsSelectors, fetchPartiesThunk } from '@/store/slices/mastersSlice';
import {
  fetchImportLimitsThunk,
  fetchImportTemplatesThunk,
  downloadSampleImportTemplateThunk,
  uploadPurchaseImportBatchThunk,
  fetchImportBatchByIdThunk,
} from '@/store/thunks/purchaseImportThunks';
import { pushToast } from '@/store/actions';
import { TODAY_ISO } from '@/utils/constants';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Badge from '@/components/ui/Badge';
import FileUploader from '@/components/shared/FileUploader';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function ExcelUploadPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const limits = useSelector((state) => state.purchaseImports.limits);
  const templates = useSelector((state) => state.purchaseImports.templates);
  const selectedBatch = useSelector((state) => state.purchaseImports.selectedBatch);
  const uploading = useSelector((state) => state.purchaseImports.uploading);
  const vendors = useSelector(vendorsSelectors.selectAll);

  const [files, setFiles] = useState([]);
  const [vendorId, setVendorId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [defaultDate, setDefaultDate] = useState(TODAY_ISO);
  const [groupingMode, setGroupingMode] = useState('PER_ROW');
  const [note, setNote] = useState('');
  const [activeBatchId, setActiveBatchId] = useState(null);
  const [duplicatePrompt, setDuplicatePrompt] = useState(null);
  const pollRef = useRef(null);

  useEffect(() => {
    dispatch(fetchImportLimitsThunk());
    dispatch(fetchImportTemplatesThunk());
    dispatch(fetchPartiesThunk({ type: 'VENDOR', isActive: 'true', pageSize: 100 }));
  }, [dispatch]);

  useEffect(() => {
    if (!activeBatchId) return undefined;
    const poll = () => dispatch(fetchImportBatchByIdThunk(activeBatchId));
    poll();
    pollRef.current = setInterval(() => {
      const currentFiles = selectedBatch?.id === activeBatchId ? selectedBatch.files || [] : [];
      const stillProcessing =
        !currentFiles.length ||
        currentFiles.some((f) => ['UPLOADED', 'QUEUED', 'PROCESSING'].includes(f.rawStatus));
      if (stillProcessing) {
        poll();
      } else {
        clearInterval(pollRef.current);
      }
    }, 2000);
    return () => clearInterval(pollRef.current);
  }, [dispatch, activeBatchId, selectedBatch?.id, selectedBatch?.files]);

  const handleUpload = async (confirmDuplicateFile = false) => {
    const rawFiles = files.map((f) => f.rawFile).filter(Boolean);
    if (!rawFiles.length) {
      dispatch(pushToast({ type: 'error', message: 'Please attach at least one Excel/CSV file.' }));
      return;
    }

    try {
      const batch = await dispatch(
        uploadPurchaseImportBatchThunk({
          files: rawFiles,
          vendorId: vendorId || undefined,
          templateId: templateId || undefined,
          defaultDate: defaultDate || undefined,
          groupingMode: groupingMode || undefined,
          note: note.trim() || undefined,
          confirmDuplicateFile,
        })
      ).unwrap();
      setActiveBatchId(batch.id);
      setFiles([]);
    } catch (err) {
      if (err?.code === 'DUPLICATE_FILE' || err?.status === 409) {
        setDuplicatePrompt(err.message || 'This exact file was already uploaded earlier. Upload again?');
        return;
      }
      dispatch(pushToast({ type: 'error', message: err?.message || 'Upload failed.' }));
    }
  };

  const maxFileMb = limits?.maxFileMb || 10;
  const acceptedExts = limits?.xlsSupported ? ['xlsx', 'xls', 'csv'] : ['xlsx', 'csv'];

  return (
    <div>
      <PageHeader
        title="Upload Vendor Purchase Excel / CSV"
        subtitle="Upload one or multiple spreadsheets — the background worker auto-detects headers, matches parties & varieties, and validates totals"
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={LuDownload}
              onClick={() => dispatch(downloadSampleImportTemplateThunk())}
            >
              Download Sample Template
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate('/purchase-imports')}>
              Upload History
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="1. Upload File(s) & Optional Hints" className="lg:col-span-2">
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Select
                label="Vendor Hint (optional)"
                placeholder="Auto-detect from Excel columns / header"
                value={vendorId}
                onChange={(e) => setVendorId(e.target.value)}
                options={vendors.map((v) => ({ value: v.id, label: `${v.name} (${v.code})` }))}
              />
              <Input
                label="Default Purchase Date"
                type="date"
                value={defaultDate}
                onChange={(e) => setDefaultDate(e.target.value)}
                helperText="Used when sheet has no Date column"
              />
              <Select
                label="Grouping Mode"
                value={groupingMode}
                onChange={(e) => setGroupingMode(e.target.value)}
                options={[
                  { value: 'PER_ROW', label: 'One Purchase per Row' },
                  { value: 'BY_BILL_NUMBER', label: 'Group by Vendor + Bill #' },
                  { value: 'BY_VENDOR_DATE', label: 'Group by Vendor + Date' },
                ]}
              />
              <Select
                label="Saved Template (optional)"
                placeholder="Auto-detect column headers"
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                options={templates.map((t) => ({ value: t.id, label: t.name }))}
              />
            </div>

            <Input
              label="Batch Note (optional)"
              placeholder="e.g. Kharif mandi lots received from Gondia arhatiyas"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />

            <FileUploader
              label={`Select Spreadsheets (${acceptedExts.map((e) => '.' + e).join(', ')})`}
              accept={acceptedExts.map((e) => '.' + e).join(',')}
              allowedExtensions={acceptedExts}
              multiple
              maxSizeMb={maxFileMb}
              uploadToServer={false}
              files={files}
              onChange={setFiles}
              helperText={`Up to ${limits?.maxFilesPerUpload || 10} files per batch, max ${maxFileMb} MB each, ${limits?.maxRowsPerFile || 10000} rows/file`}
            />

            <div className="flex justify-end">
              <Button
                icon={LuFileSpreadsheet}
                loading={uploading}
                disabled={!files.length}
                onClick={() => handleUpload(false)}
              >
                Upload &amp; Process in Background
              </Button>
            </div>
          </div>
        </Card>

        <Card title="Server Import Rules & Limits">
          <div className="space-y-2.5 text-xs">
            <div className="rounded-lg border border-border bg-surface-alt p-2.5">
              <p className="font-bold text-main">Supported Formats</p>
              <p className="text-muted mt-0.5">{(limits?.supportedFormats || ['XLSX', 'XLS', 'CSV']).join(', ')}</p>
            </div>
            <div className="rounded-lg border border-border bg-surface-alt p-2.5">
              <p className="font-bold text-main">Guardrails</p>
              <ul className="text-muted mt-1 space-y-0.5">
                <li>Max file size: {maxFileMb} MB</li>
                <li>Max rows per file: {limits?.maxRowsPerFile || 10000}</li>
                <li>Tolerance threshold: ₹{limits?.calculationToleranceRupees ?? 1}</li>
                <li>After approval: {limits?.afterApprove || 'SUBMIT'}</li>
              </ul>
            </div>
            <div className="rounded-lg border border-border bg-surface-alt p-2.5">
              <p className="font-bold text-main flex items-center gap-1">
                <LuCircleAlert className="h-3.5 w-3.5 text-warning" /> Safety Guarantee
              </p>
              <p className="text-muted mt-0.5">
                Rows stay staged in review until explicitly approved. Original files are archived permanently.
              </p>
            </div>
          </div>
        </Card>
      </div>

      {activeBatchId && selectedBatch?.id === activeBatchId && (
        <Card
          title={`Uploaded Batch — ${selectedBatch.batchNumber}`}
          subtitle={`Status: ${selectedBatch.status} • ${(selectedBatch.files || []).length} file(s)`}
          className="mt-4"
          action={
            <Button
              size="xs"
              variant="outline"
              icon={LuRefreshCw}
              onClick={() => dispatch(fetchImportBatchByIdThunk(activeBatchId))}
            >
              Refresh Status
            </Button>
          }
        >
          <div className="space-y-2">
            {(selectedBatch.files || []).map((f) => {
              const needsMap = f.rawStatus === 'NEEDS_MAPPING';
              const ready = ['READY_FOR_REVIEW', 'PARTIALLY_APPROVED', 'COMPLETED'].includes(f.rawStatus);
              return (
                <div
                  key={f.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-xs bg-surface-alt/40"
                >
                  <div>
                    <p className="font-bold text-main">{f.fileName}</p>
                    <p className="text-muted">
                      Progress: {f.progressPercent ?? 0}% • Total: {f.totalRows || 0} • Valid: {f.validRows || 0} • Warnings: {f.warningRows || 0} • Errors: {f.errorRows || 0}
                    </p>
                    {needsMap && f.detectedHeaderInfo?.sheets?.[0]?.missingFields?.length > 0 && (
                      <p className="text-warning mt-0.5">
                        Needs mapping for: {f.detectedHeaderInfo.sheets[0].missingFields.join(', ')}
                      </p>
                    )}
                    {f.failureMessage && <p className="text-danger mt-0.5">{f.failureMessage}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge status={f.status} />
                    {needsMap && (
                      <Button size="xs" icon={LuArrowRight} onClick={() => navigate(`/purchase-imports/${f.id}/mapping`)}>
                        Map Columns
                      </Button>
                    )}
                    {ready && (
                      <Button size="xs" icon={LuCircleCheck} onClick={() => navigate(`/purchase-imports/${f.id}/review`)}>
                        Review &amp; Approve
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(duplicatePrompt)}
        onClose={() => setDuplicatePrompt(null)}
        onConfirm={() => {
          setDuplicatePrompt(null);
          handleUpload(true);
        }}
        title="Duplicate File Detected"
        message={duplicatePrompt}
        confirmLabel="Upload Anyway"
        confirmVariant="warning"
      />
    </div>
  );
}
