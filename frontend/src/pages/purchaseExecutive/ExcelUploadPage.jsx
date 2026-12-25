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
import { parseSpreadsheetPreview } from '@/utils/spreadsheetPreview';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Badge from '@/components/ui/Badge';
import FileUploader from '@/components/shared/FileUploader';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import Modal from '@/components/ui/Modal';

const SAMPLE_COLUMN_ORDER = [
  'date',
  'billNumber',
  'vendorName',
  'productName',
  'category',
  'quantity',
  'unit',
  'weight',
  'rate',
  'rateUnit',
  'amount',
  'loading',
  'transportation',
  'labour',
  'commission',
  'otherExpenses',
  'netAmount',
  'remarks',
];

function sortTemplateColumnEntries(colMap) {
  const entries = colMap && typeof colMap === 'object'
    ? Object.entries(colMap).filter(([, h]) => h !== null && h !== undefined && String(h).trim() !== '')
    : [];
  const orderIdx = (key) => {
    const idx = SAMPLE_COLUMN_ORDER.indexOf(key);
    return idx === -1 ? SAMPLE_COLUMN_ORDER.length : idx;
  };
  return entries.sort(([a], [b]) => {
    const diff = orderIdx(a) - orderIdx(b);
    return diff !== 0 ? diff : String(a).localeCompare(String(b));
  });
}

export default function ExcelUploadPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const limits = useSelector((state) => state.purchaseImports.limits);
  const templates = useSelector((state) => state.purchaseImports.templates);
  const selectedBatch = useSelector((state) => state.purchaseImports.selectedBatch);
  const uploading = useSelector((state) => state.purchaseImports.uploading);
  const vendors = useSelector(vendorsSelectors.selectAll);

  const [files, setFiles] = useState([]);
  const [filePreviews, setFilePreviews] = useState([]);
  const [previewLoading, setPreviewLoading] = useState(false);

  const handleFilesChange = async (nextFiles) => {
    setFiles(nextFiles);
    const rawFiles = (nextFiles || []).map((f) => f.rawFile).filter(Boolean);
    if (rawFiles.length === 0) {
      setFilePreviews([]);
      setPreviewLoading(false);
      return;
    }
    setPreviewLoading(true);
    try {
      const results = await Promise.all(
        rawFiles.map((rf) =>
          parseSpreadsheetPreview(rf).catch((err) => ({
            fileName: rf.name,
            sizeBytes: rf.size,
            format: rf.name.toLowerCase().endsWith('.csv') ? 'CSV' : 'XLSX',
            sheetNames: [],
            headers: [],
            totalDataRows: 0,
            sampleRows: [],
            error: err?.message || 'Could not read preview locally.',
          }))
        )
      );
      setFilePreviews(results);
    } finally {
      setPreviewLoading(false);
    }
  };
  const [vendorId, setVendorId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [defaultDate, setDefaultDate] = useState(TODAY_ISO);
  const [groupingMode, setGroupingMode] = useState('BY_VENDOR_DATE');
  const [note, setNote] = useState('');
  const [activeBatchId, setActiveBatchId] = useState(null);
  const [duplicatePrompt, setDuplicatePrompt] = useState(null);
  const [sampleModalOpen, setSampleModalOpen] = useState(false);
  const [downloadingTplMap, setDownloadingTplMap] = useState({});
  const pollRef = useRef(null);

  useEffect(() => {
    dispatch(fetchImportLimitsThunk());
    dispatch(fetchImportTemplatesThunk({ pageSize: 100 }));
    dispatch(fetchPartiesThunk({ type: 'VENDOR', isActive: 'true', pageSize: 100 }));
  }, [dispatch]);

  const openSampleModal = () => {
    setSampleModalOpen(true);
    dispatch(fetchImportTemplatesThunk({ pageSize: 100 }));
  };

  const handleDownloadSample = async (tpl = null) => {
    const key = tpl?.id || 'default';
    setDownloadingTplMap((prev) => ({ ...prev, [key]: true }));
    try {
      const slug = tpl
        ? String(tpl.name || 'template').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60)
        : null;
      await dispatch(
        downloadSampleImportTemplateThunk(
          tpl ? { templateId: tpl.id, filename: `${slug || 'template'}_sample.xlsx` } : {}
        )
      ).unwrap();
      dispatch(
        pushToast({
          title: 'Sample downloaded',
          message: tpl ? `Downloaded sample for "${tpl.name}".` : 'Downloaded standard sample template.',
          variant: 'success',
        })
      );
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to download sample template.' }));
    } finally {
      setDownloadingTplMap((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  useEffect(() => {
    if (!activeBatchId) return undefined;
    dispatch(fetchImportBatchByIdThunk(activeBatchId));
    return undefined;
  }, [dispatch, activeBatchId]);

  useEffect(() => {
    if (!activeBatchId) return undefined;
    const currentFiles = selectedBatch?.id === activeBatchId ? selectedBatch.files || [] : [];
    const stillProcessing =
      !currentFiles.length ||
      currentFiles.some((f) => ['UPLOADED', 'QUEUED', 'PROCESSING'].includes(f.rawStatus));
    if (!stillProcessing) return undefined;

    pollRef.current = setInterval(() => {
      dispatch(fetchImportBatchByIdThunk(activeBatchId));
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
      setFilePreviews([]);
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
              onClick={openSampleModal}
            >
              Download Sample Template
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate('/purchase-imports')}>
              Upload History
            </Button>
          </div>
        }
      />

      {!(activeBatchId && selectedBatch?.id === activeBatchId) && (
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
                helperText="Rows for same vendor & date become 1 purchase for approval"
                options={[
                  { value: 'BY_VENDOR_DATE', label: 'Group by Vendor + Date (Recommended)' },
                  { value: 'BY_BILL_NUMBER', label: 'Group by Vendor + Bill #' },
                  { value: 'PER_ROW', label: 'One Purchase per Row' },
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
              onChange={handleFilesChange}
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
      )}

      {/* Instant Selected File Summary & Preview (before upload) */}
      {(previewLoading || filePreviews.length > 0) && (
        <Card
          title="Selected File Summary & Preview"
          subtitle="Instant preview of the spreadsheet(s) you just attached — review before uploading"
          className="mt-4"
        >
          {previewLoading ? (
            <p className="text-xs text-muted py-3">Reading spreadsheet contents...</p>
          ) : (
            <div className="space-y-4">
              {filePreviews.map((pv, idx) => (
                <div
                  key={`${pv.fileName}-${idx}`}
                  className="rounded-xl border border-border bg-surface-alt/35 p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <LuFileSpreadsheet className="h-4 w-4 text-accent shrink-0" />
                      <span className="font-bold text-sm text-main truncate">{pv.fileName}</span>
                    </div>
                    <span className="text-[11px] font-semibold text-muted">
                      {pv.format} • {(Number(pv.sizeBytes || 0) / 1024).toFixed(1)} KB
                    </span>
                  </div>

                  {/* Quick Stats */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="rounded-lg border border-border bg-surface px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Sheets</p>
                      <p className="font-bold text-main mt-0.5 truncate" title={(pv.sheetNames || []).join(', ')}>
                        {pv.sheetNames?.length ? `${pv.sheetNames.length} (${pv.sheetNames.join(', ')})` : '—'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Columns Found</p>
                      <p className="font-bold text-main mt-0.5 tabular-nums-slashed">{pv.headers?.length || 0}</p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Data Rows</p>
                      <p className="font-bold text-accent mt-0.5 tabular-nums-slashed">
                        {pv.totalDataRows === null ? '—' : pv.totalDataRows}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wide text-muted">Previewing</p>
                      <p className="font-bold text-main mt-0.5 tabular-nums-slashed">
                        All {pv.sampleRows?.length || 0} row(s)
                      </p>
                    </div>
                  </div>

                  {pv.note && (
                    <p className="text-xs text-muted">{pv.note}</p>
                  )}
                  {pv.error && (
                    <p className="text-xs text-danger">{pv.error}</p>
                  )}

                  {pv.headers?.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                        Detected Columns
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {pv.headers.map((h, ci) => (
                          <span
                            key={ci}
                            className="inline-flex items-center rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-main"
                          >
                            {h}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {pv.sampleRows?.length > 0 && (
                    <div className="max-h-[420px] overflow-auto rounded-lg border border-border bg-surface">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 z-10 bg-surface-alt">
                          <tr className="border-b border-border">
                            <th className="px-2.5 py-2 text-[10px] font-bold uppercase text-muted whitespace-nowrap">#</th>
                            {pv.headers.map((h, ci) => (
                              <th key={ci} className="px-2.5 py-2 text-[10px] font-bold uppercase text-muted whitespace-nowrap">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {pv.sampleRows.map((row, ri) => (
                            <tr key={ri} className="hover:bg-surface-alt/30">
                              <td className="px-2.5 py-1.5 text-muted tabular-nums-slashed">{ri + 1}</td>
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
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeBatchId && selectedBatch?.id === activeBatchId && (() => {
        const batchFiles = selectedBatch.files || [];
        const totals = batchFiles.reduce(
          (acc, f) => ({
            totalRows: acc.totalRows + (Number(f.totalRows) || 0),
            validRows: acc.validRows + (Number(f.validRows) || 0),
            warningRows: acc.warningRows + (Number(f.warningRows) || 0),
            errorRows: acc.errorRows + (Number(f.errorRows) || 0),
            duplicateRows: acc.duplicateRows + (Number(f.duplicateRows) || 0),
            importedRows: acc.importedRows + (Number(f.importedRows) || 0),
          }),
          { totalRows: 0, validRows: 0, warningRows: 0, errorRows: 0, duplicateRows: 0, importedRows: 0 }
        );
        const isStillProcessing = batchFiles.some((f) =>
          ['UPLOADED', 'QUEUED', 'PROCESSING'].includes(f.rawStatus)
        );
        const formatBytes = (bytes) => {
          const n = Number(bytes) || 0;
          if (n <= 0) return '—';
          if (n < 1024) return `${n} B`;
          if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
          return `${(n / (1024 * 1024)).toFixed(2)} MB`;
        };

        return (
          <Card
            title={`Excel Upload Summary — ${selectedBatch.batchNumber}`}
            subtitle={
              isStillProcessing
                ? `Processing ${batchFiles.length} file(s) in background... auto-refreshing`
                : `Batch status: ${selectedBatch.status} • ${batchFiles.length} file(s) processed`
            }
            className="mt-4"
            action={
              <div className="flex flex-wrap gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setActiveBatchId(null);
                    setFiles([]);
                    setFilePreviews([]);
                  }}
                >
                  Upload Another
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  icon={LuRefreshCw}
                  onClick={() => dispatch(fetchImportBatchByIdThunk(activeBatchId))}
                >
                  Refresh Status
                </Button>
              </div>
            }
          >
            {/* Batch Totals Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mb-4">
              <div className="rounded-lg border border-border bg-surface-alt/50 px-3 py-2">
                <p className="text-[11px] text-muted">Total Rows</p>
                <p className="text-lg font-bold text-main tabular-nums-slashed">{totals.totalRows}</p>
              </div>
              <div className="rounded-lg border border-success/30 bg-success/10 px-3 py-2">
                <p className="text-[11px] text-success">Valid Rows</p>
                <p className="text-lg font-bold text-success tabular-nums-slashed">{totals.validRows}</p>
              </div>
              <div className="rounded-lg border border-warning/35 bg-warning/10 px-3 py-2">
                <p className="text-[11px] text-warning">Warnings</p>
                <p className="text-lg font-bold text-warning tabular-nums-slashed">{totals.warningRows}</p>
              </div>
              <div className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2">
                <p className="text-[11px] text-danger">Errors</p>
                <p className="text-lg font-bold text-danger tabular-nums-slashed">{totals.errorRows}</p>
              </div>
              <div className="rounded-lg border border-warning/35 bg-warning/5 px-3 py-2">
                <p className="text-[11px] text-muted">Duplicates</p>
                <p className="text-lg font-bold text-main tabular-nums-slashed">{totals.duplicateRows}</p>
              </div>
              <div className="rounded-lg border border-accent/30 bg-accent/10 px-3 py-2">
                <p className="text-[11px] text-accent">Imported</p>
                <p className="text-lg font-bold text-accent tabular-nums-slashed">{totals.importedRows}</p>
              </div>
            </div>

            {/* Per-File Breakdown */}
            <div className="space-y-3">
              {batchFiles.map((f) => {
                const needsMap = f.rawStatus === 'NEEDS_MAPPING';
                const ready = ['READY_FOR_REVIEW', 'PARTIALLY_APPROVED', 'COMPLETED'].includes(f.rawStatus);
                const progress = Math.min(100, Math.max(0, Number(f.progressPercent ?? 0)));
                const detectedSheets = f.detectedHeaderInfo?.sheets || [];
                const missingFields = detectedSheets[0]?.missingFields || [];

                return (
                  <div
                    key={f.id}
                    className="rounded-xl border border-border p-3.5 text-xs bg-surface-alt/35 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <LuFileSpreadsheet className="h-4 w-4 text-accent shrink-0" />
                          <p className="font-bold text-sm text-main truncate">{f.fileName}</p>
                          <Badge status={f.status} />
                        </div>
                        <p className="text-[11px] text-muted">
                          Format: <strong className="text-main">{f.format || 'XLSX'}</strong>
                          {' • '}Size: <strong className="text-main">{formatBytes(f.sizeBytes)}</strong>
                          {f.sheetCount > 0 && (
                            <>
                              {' • '}Sheets: <strong className="text-main">{f.sheetCount}</strong>
                            </>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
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
                        <Button size="xs" variant="outline" onClick={() => navigate('/purchase-imports')}>
                          History
                        </Button>
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-muted">
                        <span>{['UPLOADED', 'QUEUED', 'PROCESSING'].includes(f.rawStatus) ? 'Reading and validating rows...' : 'Processing finished'}</span>
                        <span className="font-semibold text-main tabular-nums-slashed">{progress}%</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-border overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            f.rawStatus === 'FAILED' ? 'bg-danger' : progress >= 100 ? 'bg-success' : 'bg-accent'
                          }`}
                          style={{ width: `${progress}%` }}
                        />
                      </div>
                    </div>

                    {/* Row Breakdown Counts */}
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center">
                      <div className="rounded-md bg-surface border border-border px-2 py-1.5">
                        <span className="block text-[10px] text-muted">Total</span>
                        <span className="font-bold text-main tabular-nums-slashed">{f.totalRows || 0}</span>
                      </div>
                      <div className="rounded-md bg-surface border border-border px-2 py-1.5">
                        <span className="block text-[10px] text-muted">Valid</span>
                        <span className="font-bold text-success tabular-nums-slashed">{f.validRows || 0}</span>
                      </div>
                      <div className="rounded-md bg-surface border border-border px-2 py-1.5">
                        <span className="block text-[10px] text-muted">Warnings</span>
                        <span className="font-bold text-warning tabular-nums-slashed">{f.warningRows || 0}</span>
                      </div>
                      <div className="rounded-md bg-surface border border-border px-2 py-1.5">
                        <span className="block text-[10px] text-muted">Errors</span>
                        <span className="font-bold text-danger tabular-nums-slashed">{f.errorRows || 0}</span>
                      </div>
                      <div className="rounded-md bg-surface border border-border px-2 py-1.5">
                        <span className="block text-[10px] text-muted">Duplicates</span>
                        <span className="font-bold text-main tabular-nums-slashed">{f.duplicateRows || 0}</span>
                      </div>
                      <div className="rounded-md bg-surface border border-border px-2 py-1.5">
                        <span className="block text-[10px] text-muted">Imported</span>
                        <span className="font-bold text-accent tabular-nums-slashed">{f.importedRows || 0}</span>
                      </div>
                    </div>

                    {needsMap && missingFields.length > 0 && (
                      <div className="rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-[11px] text-main">
                        <strong>Column mapping needed:</strong> Could not auto-match{' '}
                        <span className="font-semibold">{missingFields.join(', ')}</span>. Click <strong>Map Columns</strong> to match them.
                      </div>
                    )}
                    {f.failureMessage && (
                      <div className="rounded-lg border border-danger/35 bg-danger/10 px-3 py-2 text-[11px] text-danger">
                        <strong>Upload error:</strong> {f.failureMessage}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        );
      })()}

      <Modal
        open={sampleModalOpen}
        onClose={() => setSampleModalOpen(false)}
        title="Download Sample Templates"
        subtitle="Choose the standard Excel format or any saved mapping template from the database"
        size="lg"
        footer={
          <Button variant="outline" size="sm" onClick={() => setSampleModalOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="space-y-3">
          {/* Standard built-in sample */}
          <div className="rounded-xl border border-accent/35 bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <LuFileSpreadsheet className="h-4 w-4 text-accent shrink-0" />
                <p className="text-sm font-bold text-main">Default Standard Template</p>
                <Badge tone="success">Built-in</Badge>
              </div>
              <p className="text-xs text-muted">
                Standard Mill ERP layout with Bill Date, Party Name, Bill No, Item Name, Quantity, Unit, Rate, Amount, charges &amp; Instructions sheet.
              </p>
            </div>
            <Button
              size="sm"
              icon={LuDownload}
              loading={Boolean(downloadingTplMap.default)}
              onClick={() => handleDownloadSample(null)}
              className="shrink-0"
            >
              Download
            </Button>
          </div>

          {/* Database mapping templates */}
          <div className="pt-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted mb-2">
              Saved Database Templates ({templates.length})
            </p>
            {templates.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-surface p-6 text-center text-xs text-muted">
                No custom mapping templates saved in the database yet. You can download the Default Standard Template above.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[52vh] overflow-y-auto pr-1">
                {templates.map((tpl) => {
                  const colEntries = sortTemplateColumnEntries(tpl.columnMap);
                  return (
                    <div
                      key={tpl.id}
                      className="rounded-xl border border-border bg-surface p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <LuFileSpreadsheet className="h-4 w-4 text-truffle shrink-0" />
                          <p className="text-sm font-bold text-main break-words">{tpl.name}</p>
                          <Badge tone={tpl.isActive === false ? 'neutral' : 'info'}>
                            {tpl.isActive === false ? 'Inactive' : 'Active'}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted">
                          Vendor: <span className="font-semibold text-main">{tpl.vendor ? `${tpl.vendor.name} (${tpl.vendor.code})` : 'Any Vendor'}</span>
                          {' • '}Header Row: <span className="font-semibold text-main">{tpl.headerRow || 1}</span>
                          {' • '}Date: <span className="font-semibold text-main">{tpl.dateFormat || 'DMY'}</span>
                          {' • '}Grouping: <span className="font-semibold text-main">{tpl.groupingMode || 'PER_ROW'}</span>
                        </p>
                        {colEntries.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {colEntries.slice(0, 12).map(([fieldKey, header]) => (
                              <span
                                key={fieldKey}
                                className="inline-flex items-center rounded border border-border bg-surface-alt px-1.5 py-0.5 text-[10px] text-main"
                                title={`ERP field: ${fieldKey}`}
                              >
                                {String(header)}
                              </span>
                            ))}
                            {colEntries.length > 12 && (
                              <span className="inline-flex items-center rounded border border-border bg-surface-alt px-1.5 py-0.5 text-[10px] text-muted">
                                +{colEntries.length - 12} more
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        icon={LuDownload}
                        loading={Boolean(downloadingTplMap[tpl.id])}
                        onClick={() => handleDownloadSample(tpl)}
                        className="shrink-0 self-start sm:self-center"
                      >
                        Download
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Modal>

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
