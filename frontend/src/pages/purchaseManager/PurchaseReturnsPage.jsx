import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import {
  LuPlus,
  LuEye,
  LuPencil,
  LuSend,
  LuCircleCheck,
  LuCircleX,
  LuCornerDownLeft,
  LuBan,
  LuRefreshCw,
} from 'react-icons/lu';
import {
  vendorsSelectors,
  warehousesSelectors,
  fetchPartiesThunk,
  fetchWarehousesThunk,
} from '@/store/slices/mastersSlice';
import {
  fetchPurchaseReturnsThunk,
  fetchPurchaseReturnByIdThunk,
  fetchPurchasesThunk,
  savePurchaseReturnThunk,
  submitPurchaseReturnThunk,
  approvePurchaseReturnThunk,
  rejectPurchaseReturnThunk,
  returnPurchaseReturnForChangesThunk,
  cancelPurchaseReturnThunk,
} from '@/store/thunks/purchaseThunks';
import { pushToast } from '@/store/actions';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline';
import ModalLoader from '@/components/ui/ModalLoader';

export default function PurchaseReturnsPage() {
  const dispatch = useDispatch();
  const { canAny } = usePermission();
  const returns = useSelector((state) => state.purchases.purchaseReturns);
  const selectedReturn = useSelector((state) => state.purchases.selectedPurchaseReturn);
  const loading = useSelector((state) => state.purchases.loading);
  const approvedPurchases = useSelector((state) =>
    state.purchases.purchases.filter((p) => p.status === 'Approved')
  );
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const warehouses = useSelector(warehousesSelectors.selectAll);
  const { filters, setFilter } = useTableFilters({ pageSize: 10 });

  const [formOpen, setFormOpen] = useState(false);
  const [editReturn, setEditReturn] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [modalLoading, setModalLoading] = useState(false);
  const [purchaseId, setPurchaseId] = useState('');
  const [returnDate, setReturnDate] = useState(TODAY_ISO);
  const [lineQtyMap, setLineQtyMap] = useState({});
  const [lineWhMap, setLineWhMap] = useState({});
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionDialog, setActionDialog] = useState(null); // { action: 'submit'|'approve'|'reject'|'return'|'cancel', item }

  const loadData = () => {
    dispatch(fetchPurchaseReturnsThunk({ pageSize: 100 }));
    dispatch(fetchPurchasesThunk({ status: 'APPROVED', pageSize: 100 }));
  };

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
    dispatch(fetchWarehousesThunk());
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const selectedPurchase = useMemo(
    () => approvedPurchases.find((p) => p.id === purchaseId) || null,
    [approvedPurchases, purchaseId]
  );

  const openCreateModal = () => {
    const first = approvedPurchases[0] || null;
    setEditReturn(null);
    setPurchaseId(first?.id || '');
    setReturnDate(TODAY_ISO);
    setReason('');
    if (first?.lines?.length) {
      const map = {};
      first.lines.forEach((l, idx) => {
        map[l.id] = idx === 0 ? String(Math.min(1, Number(l.quantity) || 1)) : '0';
      });
      setLineQtyMap(map);
    } else {
      setLineQtyMap({});
    }
    setFormOpen(true);
  };

  const openEditModal = async (ret) => {
    setEditReturn(ret);
    setFormOpen(true);
    setModalLoading(true);
    try {
      const full = await dispatch(fetchPurchaseReturnByIdThunk(ret.id)).unwrap();
      setEditReturn(full);
      setPurchaseId(full.purchaseId);
      setReturnDate(full.returnDate || TODAY_ISO);
      setReason(full.reason || '');
      const map = {};
      const whMap = {};
      (full.lines || []).forEach((l) => {
        map[l.purchaseLineId] = String(l.quantity);
        if (l.warehouseId) whMap[l.purchaseLineId] = l.warehouseId;
      });
      setLineQtyMap(map);
      setLineWhMap(whMap);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to load purchase return.' }));
      setFormOpen(false);
    } finally {
      setModalLoading(false);
    }
  };

  const openDetail = async (ret) => {
    setDetailOpen(true);
    setModalLoading(true);
    try {
      await dispatch(fetchPurchaseReturnByIdThunk(ret.id)).unwrap();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to load purchase return details.' }));
      setDetailOpen(false);
    } finally {
      setModalLoading(false);
    }
  };

  const handlePurchaseSelect = (nextPurchaseId) => {
    setPurchaseId(nextPurchaseId);
    const pur = approvedPurchases.find((p) => p.id === nextPurchaseId);
    const map = {};
    (pur?.lines || []).forEach((l, idx) => {
      map[l.id] = idx === 0 ? String(Math.min(1, Number(l.quantity) || 1)) : '0';
    });
    setLineQtyMap(map);
  };

  const estimatedPaise = useMemo(() => {
    const linesSource = editReturn ? selectedPurchase?.lines || [] : selectedPurchase?.lines || [];
    return linesSource.reduce((acc, l) => {
      const q = Number(lineQtyMap[l.id]) || 0;
      if (q <= 0) return acc;
      return acc + Math.round(q * (Number(l.ratePaise) || 0));
    }, 0);
  }, [selectedPurchase, lineQtyMap, editReturn]);

  const handleSave = async (submitAfter) => {
    if (!purchaseId || !reason.trim()) return;
    const baseLines = selectedPurchase?.lines || editReturn?.lines?.map((l) => ({ id: l.purchaseLineId, ratePaise: l.ratePaise, taxRate: l.taxRate })) || [];
    const lines = baseLines
      .map((l) => {
        const q = Number(lineQtyMap[l.id]) || 0;
        if (q <= 0) return null;
        return {
          purchaseLineId: l.id,
          warehouseId: lineWhMap[l.id] || warehouses.find((w) => w.isDefault)?.id || null,
          quantity: q,
          rate: ((Number(l.ratePaise) || 0) / 100).toFixed(2),
          taxRate: Number(l.taxRate) || 0,
        };
      })
      .filter(Boolean);

    if (!lines.length) {
      dispatch(pushToast({ type: 'error', message: 'Enter return quantity > 0 on at least one line.' }));
      return;
    }

    setSaving(true);
    try {
      const saved = await dispatch(
        savePurchaseReturnThunk({
          isEdit: Boolean(editReturn),
          id: editReturn?.id,
          version: editReturn?.version,
          purchaseId,
          returnDate,
          reason: reason.trim(),
          lines,
        })
      ).unwrap();

      if (submitAfter) {
        await dispatch(submitPurchaseReturnThunk({ id: saved.id })).unwrap();
      }
      setFormOpen(false);
      loadData();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to save purchase return.' }));
    } finally {
      setSaving(false);
    }
  };

  const handleLifecycleConfirm = async (commentOrReason) => {
    if (!actionDialog) return;
    const { action, item } = actionDialog;
    setSaving(true);
    try {
      if (action === 'submit') await dispatch(submitPurchaseReturnThunk({ id: item.id })).unwrap();
      if (action === 'approve') await dispatch(approvePurchaseReturnThunk({ id: item.id, comment: commentOrReason })).unwrap();
      if (action === 'reject') await dispatch(rejectPurchaseReturnThunk({ id: item.id, comment: commentOrReason })).unwrap();
      if (action === 'return') await dispatch(returnPurchaseReturnForChangesThunk({ id: item.id, comment: commentOrReason })).unwrap();
      if (action === 'cancel') await dispatch(cancelPurchaseReturnThunk({ id: item.id, reason: commentOrReason })).unwrap();
      setActionDialog(null);
      loadData();
      if (selectedReturn?.id === item.id) dispatch(fetchPurchaseReturnByIdThunk(item.id));
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Action failed.' }));
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    alignCol({ key: 'returnNumber', label: 'Return #', render: (r) => <span className="font-bold tabular-nums-slashed">{r.returnNumber}</span> }),
    alignCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    alignCol({
      key: 'vendor',
      label: 'Vendor',
      render: (r) => renderTruncated(r.vendor?.name || r.purchase?.vendor?.name || vendorsMap[r.vendorId]?.name || r.vendorId || '—', 'max-w-[115px] xl:max-w-[185px]'),
    }),
    alignCol({
      key: 'purchaseVoucher',
      label: 'Against Purchase',
      render: (r) => <span className="tabular-nums-slashed font-medium">{r.purchase?.voucherNumber || '—'}</span>,
    }),
    alignCol({ key: 'amountPaise', label: 'Net Return', align: 'right', cellClassName: 'tabular-nums-slashed font-medium', render: (r) => formatINR(r.amountPaise || toPaise(r.netAmount)) }),
    alignCol({ key: 'reason', label: 'Reason', render: (r) => renderTruncated(r.reason, 'max-w-[140px] xl:max-w-[230px]') }),
    alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className="!px-1.5 !text-[11px]" /> }),
    alignCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      noExport: true,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1">
          <Button size="xs" variant="ghost" className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5" icon={LuEye} title="View" onClick={() => openDetail(r)} />
          {canAny(['purchases.return.create', 'purchases.edit']) && (r.status === 'Draft' || r.status === 'Returned') && (
            <>
              <Button size="xs" variant="ghost" className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5" icon={LuPencil} title="Edit" onClick={() => openEditModal(r)} />
              <Button size="xs" variant="outline" className="!h-6 !px-1.5 !text-[11px]" icon={LuSend} onClick={() => setActionDialog({ action: 'submit', item: r })}>
                Submit
              </Button>
            </>
          )}
          {canAny(['purchases.return.approve', 'purchases.approve']) && r.status === 'Pending Approval' && (
            <>
              <Button size="xs" className="!h-6 !px-1.5 !text-[11px]" icon={LuCircleCheck} onClick={() => setActionDialog({ action: 'approve', item: r })}>Approve</Button>
              <Button size="xs" variant="outline" className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5" icon={LuCornerDownLeft} title="Send Back" onClick={() => setActionDialog({ action: 'return', item: r })} />
              <Button size="xs" variant="danger" className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5" icon={LuCircleX} title="Reject" onClick={() => setActionDialog({ action: 'reject', item: r })} />
            </>
          )}
          {canAny(['purchases.cancel', 'purchases.return.create']) && (r.status === 'Approved' || r.status === 'Pending Approval') && (
            <Button size="xs" variant="danger" className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5" icon={LuBan} title="Cancel Return" onClick={() => setActionDialog({ action: 'cancel', item: r })} />
          )}
        </div>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Purchase Returns"
        subtitle="Return damaged or off-grade grain lots against approved purchases and reverse vendor payables"
        actions={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={loadData}>Refresh</Button>
            {canAny(['purchases.return.create', 'purchases.edit']) && (
              <Button size="sm" icon={LuPlus} onClick={openCreateModal}>New Purchase Return</Button>
            )}
          </div>
        }
      />

      <DataTable
        columns={columns}
        data={returns}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[10, 20, 50]}
        alwaysShowPagination
        itemLabel="returns"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-purchase-returns"
      />

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editReturn ? `Edit ${editReturn.returnNumber || '(Draft)'}` : 'Create Purchase Return'} size="lg">
        {modalLoading ? (
          <ModalLoader title="Fetching purchase return..." subtitle="Loading return items and godown details" />
        ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label="Approved Purchase Voucher"
              required
              disabled={Boolean(editReturn)}
              value={purchaseId}
              onChange={(e) => handlePurchaseSelect(e.target.value)}
              options={approvedPurchases.map((p) => ({
                value: p.id,
                label: `${p.voucherNumber} — ${p.vendor?.name || vendorsMap[p.vendorId]?.name || ''}`,
              }))}
            />
            <Input label="Return Date" required type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} />
          </div>

          <Input
            label="Reason for Return"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Excess moisture or quality mismatch"
          />

          {selectedPurchase?.lines?.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-xs">
                <thead className="bg-surface-alt border-b border-border">
                  <tr>
                    <th className="p-2 text-left">Product</th>
                    <th className="p-2 text-right">Purchased Qty</th>
                    <th className="p-2 text-left w-40">Return From Godown</th>
                    <th className="p-2 text-right">Rate</th>
                    <th className="p-2 text-right w-36">Return Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {selectedPurchase.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="p-2 font-medium">{l.product?.name || l.productName}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{l.quantity} {l.unit}</td>
                      <td className="p-2">
                        <select
                          value={lineWhMap[l.id] ?? warehouses.find((w) => w.isDefault)?.id ?? ''}
                          onChange={(e) => setLineWhMap((prev) => ({ ...prev, [l.id]: e.target.value }))}
                          className="h-7 w-full rounded border border-border bg-surface px-1.5 text-xs"
                        >
                          <option value="">None (Unreceived)</option>
                          {warehouses.map((w) => (
                            <option key={w.id} value={w.id}>{w.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2 text-right tabular-nums-slashed">{formatINR(l.ratePaise)}</td>
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          max={l.quantity}
                          value={lineQtyMap[l.id] ?? '0'}
                          onChange={(e) => setLineQtyMap((prev) => ({ ...prev, [l.id]: e.target.value }))}
                          className="h-7 w-28 rounded border border-border bg-surface px-2 text-right text-xs tabular-nums-slashed"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-xs text-muted">Estimated Return Adjustment: <span className="font-bold text-main">{formatINR(estimatedPaise)}</span></p>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button variant="secondary" loading={saving} onClick={() => handleSave(false)}>Save Draft</Button>
            <Button loading={saving} icon={LuSend} onClick={() => handleSave(true)}>Save &amp; Submit</Button>
          </div>
        </div>
        )}
      </Modal>

      <Modal open={detailOpen} onClose={() => setDetailOpen(false)} title={modalLoading ? 'Loading...' : (selectedReturn?.returnNumber || 'Purchase Return')} size="lg">
        {modalLoading ? (
          <ModalLoader title="Fetching purchase return..." subtitle="Loading return items and approval timeline" />
        ) : selectedReturn && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold text-sm">{selectedReturn.purchase?.voucherNumber || 'Linked Purchase'}</p>
                <p className="text-muted">Date: {formatDate(selectedReturn.date)} • Net Return: {formatINR(selectedReturn.amountPaise)}</p>
              </div>
              <Badge status={selectedReturn.status} />
            </div>
            <p className="rounded border border-border bg-surface-alt p-2.5"><span className="font-semibold">Reason:</span> {selectedReturn.reason}</p>
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full text-xs">
                <thead className="bg-surface-alt border-b border-border">
                  <tr>
                    <th className="p-2 text-left">Line</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Weight (KG)</th>
                    <th className="p-2 text-right">Rate</th>
                    <th className="p-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(selectedReturn.lines || []).map((l) => (
                    <tr key={l.id}>
                      <td className="p-2 font-medium">{l.purchaseLine?.product?.name || l.productName || l.purchaseLineId}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{l.quantity} {l.unit}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{Number(l.weightKg).toFixed(3)}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{formatINR(l.ratePaise)}</td>
                      <td className="p-2 text-right font-bold tabular-nums-slashed">{formatINR(l.amountPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ApprovalTimeline record={selectedReturn} />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(actionDialog)}
        onClose={() => setActionDialog(null)}
        onConfirm={handleLifecycleConfirm}
        loading={saving}
        title={
          actionDialog?.action === 'submit'
            ? 'Submit Purchase Return'
            : actionDialog?.action === 'approve'
            ? 'Approve Purchase Return'
            : actionDialog?.action === 'return'
            ? 'Send Back for Changes'
            : actionDialog?.action === 'reject'
            ? 'Reject Purchase Return'
            : 'Cancel Purchase Return'
        }
        message={`Proceed on ${actionDialog?.item?.returnNumber || 'this purchase return'}?`}
        confirmVariant={actionDialog?.action === 'reject' || actionDialog?.action === 'cancel' ? 'danger' : 'primary'}
        requireReason={actionDialog?.action === 'reject' || actionDialog?.action === 'return' || actionDialog?.action === 'cancel'}
      />
    </div>
  );
}
