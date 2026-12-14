import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuDownload, LuCircleCheck, LuArrowLeft, LuCircleAlert } from 'react-icons/lu';
import { fetchPartiesThunk } from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import { pushToast, addActivityLog } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

const STATUS_TABS = ['ALL', 'VALID', 'ERROR', 'DUPLICATE', 'COMMITTED'];

export default function PartyImport({ partyType = 'vendor' }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const isCustomer = partyType === 'customer';
  const apiType = isCustomer ? 'CUSTOMER' : 'VENDOR';
  const title = isCustomer ? 'Import Customers from Excel / CSV' : 'Import Vendors from Excel / CSV';
  const backPath = isCustomer ? '/customers' : '/vendors';

  const [batch, setBatch] = useState(null);
  const [rows, setRows] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [uploading, setUploading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadBatchRows = async (batchId, status = 'ALL') => {
    const [batchRes, rowsRes] = await Promise.all([
      masterService.getPartyImportBatch(batchId),
      masterService.getPartyImportRows(batchId, {
        pageSize: 100,
        ...(status !== 'ALL' ? { status } : {}),
      }),
    ]);
    setBatch(batchRes);
    setRows(rowsRes.items || rowsRes.data || []);
  };

  const handleDownloadTemplate = async () => {
    setErrorMsg('');
    try {
      await masterService.downloadPartyImportTemplate(apiType);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to download template.');
    }
  };

  const handleDownloadErrors = async () => {
    if (!batch?.id) return;
    setErrorMsg('');
    try {
      await masterService.downloadPartyImportErrors(batch.id);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to download errors CSV.');
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    setUploading(true);
    try {
      const uploaded = await masterService.uploadPartyImport(file, apiType);
      setStatusFilter('ALL');
      await loadBatchRows(uploaded.id, 'ALL');
      dispatch(pushToast({ type: 'success', message: `Validated ${uploaded.totalRows ?? 0} rows.` }));
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to upload and validate file.');
    } finally {
      setUploading(false);
    }
  };

  const handleStatusTab = async (status) => {
    setStatusFilter(status);
    if (!batch?.id) return;
    try {
      const rowsRes = await masterService.getPartyImportRows(batch.id, {
        pageSize: 100,
        ...(status !== 'ALL' ? { status } : {}),
      });
      setRows(rowsRes.items || rowsRes.data || []);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to filter rows.');
    }
  };

  const handleCommit = async () => {
    if (!batch?.id) return;
    setImporting(true);
    setErrorMsg('');
    try {
      const committed = await masterService.commitPartyImport(batch.id);
      await loadBatchRows(batch.id, 'ALL');
      await dispatch(fetchPartiesThunk({ type: apiType })).unwrap();
      dispatch(
        addActivityLog({
          module: isCustomer ? 'Customers' : 'Vendors',
          action: 'Imported',
          details: `Committed ${committed.committedRows ?? batch.validRows} ${partyType}(s) from ${batch.fileName}`,
        })
      );
      dispatch(
        pushToast({
          type: 'success',
          message: `Imported ${committed.committedRows ?? batch.validRows} ${partyType}(s) successfully.`,
        })
      );
      navigate(backPath);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to commit import batch.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={title}
        subtitle="Upload an .xlsx or .csv file using the downloadable Excel template (legacy .xls is rejected)."
        actions={
          <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate(backPath)}>
            Back
          </Button>
        }
      />

      {errorMsg && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger">
          <LuCircleAlert className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="1. Download Template & Upload">
          <div className="space-y-3">
            <Button variant="outline" size="sm" icon={LuDownload} onClick={handleDownloadTemplate}>
              Download Excel Template (.xlsx)
            </Button>

            <div className="border-t border-border pt-3 space-y-2">
              <label className="block text-xs font-medium text-main">Select Excel (.xlsx) or CSV File</label>
              <input
                type="file"
                accept=".csv,.xlsx"
                disabled={uploading}
                onChange={handleFileUpload}
                className="block w-full text-xs text-muted file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface-alt file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-main"
              />
              {uploading && <p className="text-[11px] text-muted">Uploading and validating rows...</p>}
            </div>

            {batch && (
              <div className="border-t border-border pt-3 space-y-1.5 text-xs">
                <div className="flex justify-between"><span className="text-muted">File:</span><span className="font-medium truncate max-w-[160px]">{batch.fileName}</span></div>
                <div className="flex justify-between"><span className="text-muted">Batch Status:</span><Badge status={batch.status} /></div>
                <div className="flex justify-between"><span className="text-muted">Total Rows:</span><span className="font-bold tabular-nums-slashed">{batch.totalRows}</span></div>
                <div className="flex justify-between text-success"><span>Valid:</span><span className="font-bold tabular-nums-slashed">{batch.validRows}</span></div>
                <div className="flex justify-between text-danger"><span>Errors:</span><span className="font-bold tabular-nums-slashed">{batch.errorRows}</span></div>
                <div className="flex justify-between text-warning"><span>Duplicates:</span><span className="font-bold tabular-nums-slashed">{batch.duplicateRows}</span></div>
                {(batch.errorRows > 0 || batch.duplicateRows > 0) && (
                  <Button size="xs" variant="outline" icon={LuDownload} onClick={handleDownloadErrors} className="w-full mt-2">
                    Download Errors CSV
                  </Button>
                )}
              </div>
            )}
          </div>
        </Card>

        <Card
          title={`2. Validation Preview (${rows.length})`}
          className="lg:col-span-2"
          action={
            batch && batch.validRows > 0 && batch.status !== 'COMMITTED' ? (
              <Button size="sm" icon={LuCircleCheck} loading={importing} onClick={handleCommit}>
                Commit {batch.validRows} Valid Records
              </Button>
            ) : null
          }
        >
          {batch && (
            <div className="flex flex-wrap gap-1.5 mb-3">
              {STATUS_TABS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => handleStatusTab(s)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                    statusFilter === s
                      ? 'bg-secondary text-palladian border-secondary'
                      : 'bg-surface-alt text-muted border-border hover:text-main'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {!batch ? (
            <p className="text-xs text-muted py-6 text-center">Download the template, fill in your rows, and upload the .xlsx or .csv file to validate.</p>
          ) : rows.length === 0 ? (
            <p className="text-xs text-muted py-6 text-center">No rows match the selected status filter.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface-alt text-left">
                    <th className="p-2">#</th>
                    <th className="p-2">Name</th>
                    <th className="p-2">Mobile</th>
                    <th className="p-2">GSTIN</th>
                    <th className="p-2">Status</th>
                    <th className="p-2">Notes / Errors</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {rows.map((r) => {
                    const data = r.mapped || r.raw || {};
                    const errText = Array.isArray(r.errors)
                      ? r.errors.map((e) => e.message || e.field || String(e)).join('; ')
                      : '';
                    return (
                      <tr key={r.id || r.rowNumber}>
                        <td className="p-2 tabular-nums-slashed text-muted">{r.rowNumber}</td>
                        <td className="p-2 font-medium">{data.name || data.Name || '—'}</td>
                        <td className="p-2 tabular-nums-slashed">{data.mobile || data.Mobile || '—'}</td>
                        <td className="p-2 tabular-nums-slashed">{data.gstin || data.GSTIN || '—'}</td>
                        <td className="p-2">
                          <Badge status={r.status === 'VALID' || r.status === 'COMMITTED' ? 'Valid' : r.status === 'DUPLICATE' ? 'Warning' : 'Error'} label={r.status} />
                        </td>
                        <td className="p-2 text-[11px] text-danger">{errText || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
