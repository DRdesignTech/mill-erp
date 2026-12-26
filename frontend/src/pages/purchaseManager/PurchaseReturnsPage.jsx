import { useState, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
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
  fetchPartiesThunk,
} from '@/store/slices/mastersSlice';
import {
  fetchPurchaseReturnsThunk,
  fetchPurchaseReturnByIdThunk,
  submitPurchaseReturnThunk,
  approvePurchaseReturnThunk,
  rejectPurchaseReturnThunk,
  returnPurchaseReturnForChangesThunk,
  cancelPurchaseReturnThunk,
} from '@/store/thunks/purchaseThunks';
import { pushToast } from '@/store/actions';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline';
import ModalLoader from '@/components/ui/ModalLoader';

export default function PurchaseReturnsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { canAny } = usePermission();
  const returns = useSelector((state) => state.purchases.purchaseReturns);
  const selectedReturn = useSelector((state) => state.purchases.selectedPurchaseReturn);
  const loading = useSelector((state) => state.purchases.loading);
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const { filters, setFilter } = useTableFilters({ pageSize: 10 });

  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionDialog, setActionDialog] = useState(null); // { action: 'submit'|'approve'|'reject'|'return'|'cancel', item }

  const loadData = () => {
    dispatch(fetchPurchaseReturnsThunk({ pageSize: 100 }));
  };

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const openDetail = async (ret) => {
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      await dispatch(fetchPurchaseReturnByIdThunk(ret.id)).unwrap();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to load return details.' }));
    } finally {
      setDetailLoading(false);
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
              <Button size="xs" variant="ghost" className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5" icon={LuPencil} title="Edit" onClick={() => navigate(`/purchase-returns/${r.id}/edit`)} />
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
              <Button size="sm" icon={LuPlus} onClick={() => navigate('/purchase-returns/new')}>New Purchase Return</Button>
            )}
          </div>
        }
      />

      <DataTable
        columns={columns}
        data={returns}
        loading={loading}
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

      <Modal open={detailOpen} onClose={() => setDetailOpen(false)} title={detailLoading ? 'Loading Return...' : (selectedReturn?.returnNumber || 'Purchase Return')} size="lg">
        {detailLoading ? (
          <ModalLoader title="Loading purchase return..." subtitle="Fetching returned lines and approval history" />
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
                    <th className="p-2 text-left">Product</th>
                    <th className="p-2 text-left">Godown</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Weight (KG)</th>
                    <th className="p-2 text-right">Rate</th>
                    <th className="p-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(selectedReturn.lines || []).map((l) => (
                    <tr key={l.id}>
                      <td className="p-2 font-medium">{l.product?.name || l.purchaseLine?.product?.name || l.productName || l.purchaseLineId}</td>
                      <td className="p-2 text-muted">{l.warehouse?.name || '—'}</td>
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
