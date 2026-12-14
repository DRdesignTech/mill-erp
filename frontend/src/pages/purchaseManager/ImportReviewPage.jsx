import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuCircleCheck, LuCircleX, LuTrash2, LuArrowRight, LuTriangleAlert } from 'react-icons/lu';
import { vendorsSelectors, productsSelectors } from '@/store/slices/mastersSlice';
import { updateExcelImport } from '@/store/slices/purchasesSlice';
import { approveImportRowsThunk } from '@/store/thunks/purchaseThunks';
import { validateImportRow } from '@/utils/validators';
import { usePermission } from '@/hooks/usePermission';
import { useUnsavedWarning } from '@/hooks/useUnsavedWarning';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Stepper from '@/components/shared/Stepper';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function ImportReviewPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const imp = useSelector((state) => state.purchases.excelImports.find((i) => i.id === id));
  const vendors = useSelector(vendorsSelectors.selectAll);
  const products = useSelector(productsSelectors.selectAll);
  const existingPurchases = useSelector((state) => state.purchases.purchases);

  const rows = useMemo(() => imp?.rows || [], [imp]);
  const [filterChip, setFilterChip] = useState('All');
  const [dirty, setDirty] = useState(false);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const [approving, setApproving] = useState(false);

  useUnsavedWarning(dirty);

  const counts = useMemo(() => {
    const c = { All: rows.length, Valid: 0, Error: 0, Duplicate: 0, Approved: 0, Rejected: 0 };
    rows.forEach((r) => {
      if (c[r.status] !== undefined) c[r.status] += 1;
    });
    return c;
  }, [rows]);

  const visibleRows = useMemo(
    () => (filterChip === 'All' ? rows : rows.filter((r) => r.status === filterChip)),
    [rows, filterChip]
  );

  if (!imp) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Import batch not found.</p>
        <Button className="mt-3" onClick={() => navigate('/purchase-imports')}>Upload History</Button>
      </div>
    );
  }

  const revalidateAndSave = (nextRows) => {
    const fingerprints = existingPurchases.map((p) => {
      const l = p.lines?.[0] || {};
      const vn = vendors.find((v) => v.id === p.vendorId)?.name || '';
      return `${p.date}|${vn.toLowerCase()}|${(l.productName || '').toLowerCase()}|${l.quantity}|${Math.round((l.ratePaise || 0) / 100)}`;
    });

    const revalidated = nextRows.map((r) => {
      if (r.status === 'Approved' || r.status === 'Rejected') return r;
      const { errors, status, fingerprint } = validateImportRow(r, fingerprints, vendors, products);
      fingerprints.push(fingerprint);
      return { ...r, errors, status };
    });

    setDirty(false);
    dispatch(updateExcelImport({ id: imp.id, rows: revalidated }));
  };

  const handleCellChange = (rowId, field, value) => {
    const next = rows.map((r) => {
      if (r.id !== rowId) return r;
      const updated = { ...r, [field]: value };
      if (field === 'quantity' || field === 'rate') {
        const q = Number(updated.quantity) || 0;
        const rt = Number(updated.rate) || 0;
        updated.totalAmount = Math.round(q * rt * 100) / 100;
        updated.weightKg = q * 100;
        updated.netAmount =
          Math.round(
            (updated.totalAmount +
              (Number(updated.commission) || 0) +
              (Number(updated.transportation) || 0) +
              (Number(updated.otherExpenses) || 0)) *
              100
          ) / 100;
      }
      return updated;
    });
    revalidateAndSave(next);
  };

  const handleApproveRow = async (rowId) => {
    setApproving(true);
    try {
      await dispatch(approveImportRowsThunk({ importId: imp.id, rowIds: [rowId] })).unwrap();
      setDirty(false);
    } finally {
      setApproving(false);
    }
  };

  const handleRejectRow = (rowId) => {
    const next = rows.map((r) => (r.id === rowId ? { ...r, status: 'Rejected' } : r));
    dispatch(updateExcelImport({ id: imp.id, rows: next }));
    dispatch(pushToast({ type: 'info', message: 'Row marked as Rejected.' }));
  };

  const handleRemoveDuplicate = (rowId) => {
    const next = rows.filter((r) => r.id !== rowId);
    revalidateAndSave(next);
    dispatch(pushToast({ type: 'info', message: 'Duplicate row removed.' }));
  };

  const handleApproveAllValid = async () => {
    const validIds = rows.filter((r) => r.status === 'Valid').map((r) => r.id);
    if (!validIds.length) return;
    setApproving(true);
    try {
      await dispatch(approveImportRowsThunk({ importId: imp.id, rowIds: validIds })).unwrap();
      setDirty(false);
      setConfirmBulkOpen(false);
    } finally {
      setApproving(false);
    }
  };

  const canApprove = can('imports.approve');

  return (
    <div>
      <PageHeader
        title={`Review & Approve — ${imp.fileName}`}
        subtitle="Edit highlighted cells inline to resolve validation errors, remove duplicates, and approve valid rows into Purchases."
        badge={<Badge status={imp.status} />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate(`/purchase-imports/${imp.id}/mapping`)}>
              Edit Mapping
            </Button>
            {canApprove && counts.Valid > 0 && (
              <Button size="sm" icon={LuCircleCheck} loading={approving} onClick={() => setConfirmBulkOpen(true)}>
                Approve All Valid ({counts.Valid})
              </Button>
            )}
            {counts.Approved > 0 && (
              <Button variant="secondary" size="sm" onClick={() => navigate('/purchases')}>
                View Purchases <LuArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        }
      />

      <Stepper steps={['Upload', 'Preview', 'Map Columns', 'Validate', 'Review', 'Result']} currentStep={counts.Approved > 0 && counts.Valid === 0 ? 5 : 4} />

      {!canApprove && (
        <div className="mb-3 rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning flex items-center gap-2">
          <LuTriangleAlert className="h-4 w-4 shrink-0" />
          <span>Purchase Executives can fix errors inline, while Purchase Manager or Owner approves rows into Purchases.</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-4">
        {['All', 'Valid', 'Error', 'Duplicate', 'Approved', 'Rejected'].map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => setFilterChip(chip)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
              filterChip === chip
                ? 'bg-secondary text-secondary-fg border-secondary font-bold'
                : 'bg-surface text-main border-border hover:bg-surface-alt'
            }`}
          >
            {chip} ({counts[chip]})
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-border bg-surface overflow-x-auto max-h-[65vh] shadow-xs">
        <table className="w-full text-xs border-collapse">
          <thead className="sticky top-0 z-10 bg-surface-alt border-b border-border text-main">
            <tr>
              <th className="p-2 text-left">#</th>
              <th className="p-2 text-left">Status</th>
              <th className="p-2 text-left min-w-[125px]">Date</th>
              <th className="p-2 text-left min-w-[180px]">Vendor</th>
              <th className="p-2 text-left min-w-[180px]">Product</th>
              <th className="p-2 text-right min-w-[80px]">Qty</th>
              <th className="p-2 text-right min-w-[95px]">Rate (₹)</th>
              <th className="p-2 text-right min-w-[105px]">Total (₹)</th>
              <th className="p-2 text-right min-w-[90px]">Charges</th>
              <th className="p-2 text-right min-w-[110px]">Net (₹)</th>
              <th className="p-2 text-left min-w-[170px]">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {visibleRows.map((r) => {
              const locked = r.status === 'Approved' || r.status === 'Rejected';
              const errs = r.errors || {};
              const charges = (Number(r.commission) || 0) + (Number(r.transportation) || 0) + (Number(r.otherExpenses) || 0);
              return (
                <tr key={r.id} className={r.status === 'Error' ? 'bg-danger-soft/30' : r.status === 'Duplicate' ? 'bg-warning-soft/30' : ''}>
                  <td className="p-2 tabular-nums-slashed text-muted">{r.rowNo}</td>
                  <td className="p-2"><Badge status={r.status} /></td>
                  <td className="p-2">
                    <input
                      type="text"
                      disabled={locked}
                      value={r.purchaseDate || ''}
                      onChange={(e) => handleCellChange(r.id, 'purchaseDate', e.target.value)}
                      className={`w-full h-7 rounded border px-1.5 tabular-nums-slashed ${errs.purchaseDate ? 'border-danger bg-danger-soft/40' : 'border-border bg-surface'}`}
                    />
                    {errs.purchaseDate && <p className="text-[10px] text-danger mt-0.5">{errs.purchaseDate}</p>}
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      list="vendor-names-list"
                      disabled={locked}
                      value={r.vendorName || ''}
                      onChange={(e) => handleCellChange(r.id, 'vendorName', e.target.value)}
                      className={`w-full h-7 rounded border px-1.5 ${errs.vendorName ? 'border-danger bg-danger-soft/40' : 'border-border bg-surface'}`}
                    />
                    {errs.vendorName && <p className="text-[10px] text-danger mt-0.5">{errs.vendorName}</p>}
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      list="product-names-list"
                      disabled={locked}
                      value={r.productName || ''}
                      onChange={(e) => handleCellChange(r.id, 'productName', e.target.value)}
                      className={`w-full h-7 rounded border px-1.5 ${errs.productName ? 'border-danger bg-danger-soft/40' : 'border-border bg-surface'}`}
                    />
                    {errs.productName && <p className="text-[10px] text-danger mt-0.5">{errs.productName}</p>}
                  </td>
                  <td className="p-2">
                    <input
                      type="number"
                      disabled={locked}
                      value={r.quantity}
                      onChange={(e) => handleCellChange(r.id, 'quantity', e.target.value)}
                      className={`w-full h-7 rounded border px-1.5 text-right tabular-nums-slashed ${errs.quantity ? 'border-danger bg-danger-soft/40' : 'border-border bg-surface'}`}
                    />
                    {errs.quantity && <p className="text-[10px] text-danger mt-0.5">{errs.quantity}</p>}
                  </td>
                  <td className="p-2">
                    <input
                      type="number"
                      disabled={locked}
                      value={r.rate}
                      onChange={(e) => handleCellChange(r.id, 'rate', e.target.value)}
                      className={`w-full h-7 rounded border px-1.5 text-right tabular-nums-slashed ${errs.rate ? 'border-danger bg-danger-soft/40' : 'border-border bg-surface'}`}
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="number"
                      disabled={locked}
                      value={r.totalAmount}
                      onChange={(e) => handleCellChange(r.id, 'totalAmount', e.target.value)}
                      className={`w-full h-7 rounded border px-1.5 text-right tabular-nums-slashed ${errs.totalAmount ? 'border-danger bg-danger-soft/40' : 'border-border bg-surface'}`}
                    />
                    {errs.totalAmount && <p className="text-[10px] text-danger mt-0.5">{errs.totalAmount}</p>}
                  </td>
                  <td className="p-2 text-right tabular-nums-slashed text-muted">₹{charges.toFixed(2)}</td>
                  <td className="p-2">
                    <input
                      type="number"
                      disabled={locked}
                      value={r.netAmount}
                      onChange={(e) => handleCellChange(r.id, 'netAmount', e.target.value)}
                      className={`w-full h-7 rounded border px-1.5 text-right tabular-nums-slashed font-bold ${errs.netAmount ? 'border-danger bg-danger-soft/40' : 'border-border bg-surface'}`}
                    />
                  </td>
                  <td className="p-2">
                    {!locked && (
                      <div className="flex items-center gap-1">
                        {canApprove && r.status === 'Valid' && (
                          <Button size="xs" variant="outline" icon={LuCircleCheck} onClick={() => handleApproveRow(r.id)}>
                            Approve
                          </Button>
                        )}
                        {r.status === 'Duplicate' && (
                          <Button size="xs" variant="danger" icon={LuTrash2} onClick={() => handleRemoveDuplicate(r.id)}>
                            Remove
                          </Button>
                        )}
                        <Button size="xs" variant="ghost" icon={LuCircleX} onClick={() => handleRejectRow(r.id)}>
                          Reject
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <datalist id="vendor-names-list">
        {vendors.map((v) => <option key={v.id} value={v.name} />)}
      </datalist>
      <datalist id="product-names-list">
        {products.map((p) => <option key={p.id} value={p.name} />)}
      </datalist>

      <ConfirmDialog
        open={confirmBulkOpen}
        onClose={() => setConfirmBulkOpen(false)}
        onConfirm={handleApproveAllValid}
        loading={approving}
        title="Approve All Valid Rows"
        message={`This will convert ${counts.Valid} valid row(s) into approved Purchase Vouchers and update vendor ledgers automatically.`}
        confirmLabel={`Approve ${counts.Valid} Purchases`}
      />
    </div>
  );
}
