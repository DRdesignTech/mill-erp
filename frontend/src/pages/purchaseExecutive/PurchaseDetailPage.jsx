import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import { LuArrowLeft, LuCircleCheck, LuCircleX, LuBan, LuTruck, LuPencil } from 'react-icons/lu';
import { vendorsSelectors } from '@/store/slices/mastersSlice';
import { approvePurchaseThunk, rejectPurchaseThunk, cancelPurchaseThunk } from '@/store/thunks/purchaseThunks';
import { buildPurchaseJournal } from '@/utils/accounting';
import { formatINR, formatDate } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline';
import JournalEntryPreview from '@/components/shared/JournalEntryPreview';
import AttachmentViewer from '@/components/shared/AttachmentViewer';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function PurchaseDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const purchase = useSelector((state) => state.purchases.purchases.find((p) => p.id === id));
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const pickups = useSelector((state) => state.pickups.pickups.filter((pk) => pk.purchaseId === id));
  const threshold = useSelector((state) => state.admin.approvalRules.find((r) => r.module === 'Purchase')?.thresholdPaise || 10000000);
  const currentUser = useSelector((state) => state.auth.currentUser);

  const [dialog, setDialog] = useState(null); // 'approve' | 'reject' | 'cancel'
  const [busy, setBusy] = useState(false);

  const vendor = purchase ? vendorsMap[purchase.vendorId] : null;
  const journalLines = useMemo(() => buildPurchaseJournal(purchase, vendor?.name), [purchase, vendor]);

  if (!purchase) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Purchase voucher not found.</p>
        <Button className="mt-3" onClick={() => navigate('/purchases')}>Back to Purchases</Button>
      </div>
    );
  }

  const needsOwner = purchase.finalAmountPaise > threshold;
  const canApproveHere =
    can('purchases.approve') &&
    (purchase.status === 'Pending Approval' || purchase.status === 'Draft') &&
    (!needsOwner || currentUser?.roleCode === 'OW');

  const handleConfirm = async (reason) => {
    setBusy(true);
    try {
      if (dialog === 'approve') await dispatch(approvePurchaseThunk(purchase.id)).unwrap();
      if (dialog === 'reject') await dispatch(rejectPurchaseThunk({ id: purchase.id, reason })).unwrap();
      if (dialog === 'cancel') await dispatch(cancelPurchaseThunk({ id: purchase.id, reason })).unwrap();
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={purchase.voucherNumber}
        subtitle={`Vendor: ${vendor?.name || purchase.vendorId} • Date: ${formatDate(purchase.date)}`}
        badge={
          <div className="flex items-center gap-1.5">
            <Badge status={purchase.source} />
            <Badge status={purchase.status} />
            <Badge status={purchase.paymentStatus} />
          </div>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" icon={LuArrowLeft} onClick={() => navigate('/purchases')}>Back</Button>
            {can('purchases.edit') && (purchase.status === 'Draft' || purchase.status === 'Pending Approval') && (
              <Button variant="outline" size="sm" icon={LuPencil} onClick={() => navigate(`/purchases/${purchase.id}/edit`)}>Edit</Button>
            )}
            {can('pickups.create') && purchase.status === 'Approved' && (
              <Button variant="outline" size="sm" icon={LuTruck} onClick={() => navigate(`/pickups/new?purchaseId=${purchase.id}`)}>
                Schedule Pickup
              </Button>
            )}
            {canApproveHere && (
              <Button size="sm" icon={LuCircleCheck} onClick={() => setDialog('approve')}>Approve</Button>
            )}
            {can('purchases.approve') && purchase.status === 'Pending Approval' && (
              <Button variant="danger" size="sm" icon={LuCircleX} onClick={() => setDialog('reject')}>Reject</Button>
            )}
            {can('purchases.cancel') && purchase.status === 'Approved' && (
              <Button variant="danger" size="sm" icon={LuBan} onClick={() => setDialog('cancel')}>Cancel Voucher</Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <Card title="Purchased Grain & Pulses Lines">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border bg-surface-alt">
                    <th className="p-2 text-left">Variety</th>
                    <th className="p-2 text-left">Category</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Weight (KG)</th>
                    <th className="p-2 text-right">Rate (₹)</th>
                    <th className="p-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(purchase.lines || []).map((l) => (
                    <tr key={l.id}>
                      <td className="p-2 font-medium">{l.productName}</td>
                      <td className="p-2 text-muted">{l.category}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{l.quantity} {l.unit}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{Number(l.weightKg).toFixed(3)} KG</td>
                      <td className="p-2 text-right tabular-nums-slashed">{formatINR(l.ratePaise)}</td>
                      <td className="p-2 text-right font-bold tabular-nums-slashed">{formatINR(l.amountPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2 border-t border-border pt-3 text-xs">
              <div><span className="text-muted">Loading:</span> <span className="tabular-nums-slashed font-medium">{formatINR(purchase.loadingPaise)}</span></div>
              <div><span className="text-muted">Transport:</span> <span className="tabular-nums-slashed font-medium">{formatINR(purchase.transportPaise)}</span></div>
              <div><span className="text-muted">Labour:</span> <span className="tabular-nums-slashed font-medium">{formatINR(purchase.labourPaise)}</span></div>
              <div><span className="text-muted">Commission:</span> <span className="tabular-nums-slashed font-medium">{formatINR(purchase.commissionPaise)}</span></div>
              <div><span className="text-muted">Other:</span> <span className="tabular-nums-slashed font-medium">{formatINR(purchase.otherExpensesPaise)}</span></div>
              <div className="font-bold text-sm"><span className="text-muted">Final Total:</span> <span className="tabular-nums-slashed text-accent">{formatINR(purchase.finalAmountPaise)}</span></div>
            </div>
          </Card>

          <JournalEntryPreview entries={journalLines} />

          <Card title="Linked Material Pickups" subtitle={`${pickups.length} pickup(s) linked to this purchase`}>
            {pickups.length === 0 ? (
              <p className="text-xs text-muted">No pickups scheduled yet for this purchase.</p>
            ) : (
              <div className="space-y-2">
                {pickups.map((pk) => (
                  <div
                    key={pk.id}
                    onClick={() => navigate(`/pickups/${pk.id}`)}
                    className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs hover:bg-surface-alt cursor-pointer"
                  >
                    <div>
                      <span className="font-bold">{pk.pickupNumber}</span>
                      <span className="text-muted ml-2">{pk.pickupPerson} • {pk.vehicleNumber}</span>
                    </div>
                    <Badge status={pk.status} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Approval & Audit Trail">
            <ApprovalTimeline record={purchase} />
          </Card>
          <Card title="Purchase Bill Attachment">
            <AttachmentViewer attachments={purchase.billAttachment ? [purchase.billAttachment] : []} emptyText="No vendor bill attached." />
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(dialog)}
        onClose={() => setDialog(null)}
        onConfirm={handleConfirm}
        loading={busy}
        title={dialog === 'approve' ? 'Approve Purchase' : dialog === 'reject' ? 'Reject Purchase' : 'Cancel Purchase Voucher'}
        message={
          dialog === 'approve'
            ? `Approve ${purchase.voucherNumber} for ${formatINR(purchase.finalAmountPaise)} and post to vendor ledger?`
            : dialog === 'reject'
            ? `Reject ${purchase.voucherNumber}?`
            : `Cancel ${purchase.voucherNumber}? This reverses the accounting impact while retaining the audit record.`
        }
        confirmLabel={dialog === 'approve' ? 'Approve Purchase' : dialog === 'reject' ? 'Reject' : 'Cancel Voucher'}
        confirmVariant={dialog === 'approve' ? 'primary' : 'danger'}
        requireReason={dialog === 'reject' || dialog === 'cancel'}
      />
    </div>
  );
}
