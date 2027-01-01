import { useState, useMemo, useEffect, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useParams, useNavigate } from 'react-router';
import {
  LuArrowLeft,
  LuCircleCheck,
  LuCircleX,
  LuBan,
  LuTruck,
  LuPencil,
  LuSend,
  LuCopy,
  LuCornerDownLeft,
  LuUpload,
  LuCreditCard,
  LuScale,
} from 'react-icons/lu';
import { vendorsSelectors } from '@/store/slices/mastersSlice';
import {
  fetchPurchaseByIdThunk,
  submitPurchaseThunk,
  approvePurchaseThunk,
  rejectPurchaseThunk,
  returnPurchaseForChangesThunk,
  cancelPurchaseThunk,
  clonePurchaseThunk,
  uploadPurchaseAttachmentThunk,
  deletePurchaseAttachmentThunk,
  downloadPurchaseAttachmentThunk,
} from '@/store/thunks/purchaseThunks';
import { fetchPurchaseReceiptSummaryThunk } from '@/store/thunks/pickupThunks';
import * as salesFinanceService from '@/services/salesFinanceService';
import { pushToast } from '@/store/actions';
import { buildPurchaseJournal } from '@/utils/accounting';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { validatePaymentDetails } from '@/utils/paymentValidation';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import MoneyInput from '@/components/shared/MoneyInput';
import PaymentDetailsForm from '@/components/shared/PaymentDetailsForm';
import ApprovalTimeline from '@/components/shared/ApprovalTimeline';
import JournalEntryPreview from '@/components/shared/JournalEntryPreview';
import AttachmentViewer from '@/components/shared/AttachmentViewer';
import ConfirmDialog from '@/components/shared/ConfirmDialog';

export default function PurchaseDetailPage() {
  const { id } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can, canAny } = usePermission();
  const fileInputRef = useRef(null);

  const purchase = useSelector((state) => {
    if (state.purchases.selectedPurchase?.id === id) return state.purchases.selectedPurchase;
    return state.purchases.purchases.find((p) => p.id === id) || null;
  });
  const loading = useSelector((state) => state.purchases.loading);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const receiptSummary = useSelector((state) =>
    state.pickups.purchaseReceiptSummary?.purchaseId === id ? state.pickups.purchaseReceiptSummary : null
  );
  const pickups = receiptSummary?.pickups || [];

  const [dialog, setDialog] = useState(null); // 'submit' | 'approve' | 'reject' | 'return' | 'cancel' | 'duplicateSubmit'
  const [busy, setBusy] = useState(false);
  const [purchasePayments, setPurchasePayments] = useState([]);
  const [paymentAttachments, setPaymentAttachments] = useState([]);
  const [weightDiff, setWeightDiff] = useState(null);
  const [payModal, setPayModal] = useState(false);
  const [payAmountPaise, setPayAmountPaise] = useState(0);
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payDetails, setPayDetails] = useState({ mode: 'NEFT', transactionId: '', rrn: '', utr: '', remarks: '' });
  const [payFiles, setPayFiles] = useState([]);

  const loadPurchasePayments = () => {
    if (!id) return;
    salesFinanceService.listPurchasePayments(id).then(async (list) => {
      const rows = Array.isArray(list)
        ? list
        : Array.isArray(list?.settlements)
          ? list.settlements
          : [];
      setPurchasePayments(rows);

      // Load any payment proof attachments linked to these payments so they appear in Purchase Attachments
      const uniquePaymentIds = Array.from(
        new Set(rows.map((s) => s.payment?.id || s.sourceId).filter(Boolean))
      );
      if (uniquePaymentIds.length === 0) {
        setPaymentAttachments([]);
        return;
      }
      const collected = [];
      await Promise.all(
        uniquePaymentIds.map(async (pid) => {
          try {
            const pay = await salesFinanceService.fetchPaymentById(pid);
            const atts = Array.isArray(pay?.attachments) ? pay.attachments : [];
            atts.forEach((att) => {
              collected.push({
                ...att,
                _paymentId: pid,
                _paymentNumber: pay?.paymentNumber || 'Payment',
                originalName: att.originalName || att.name || 'Payment Proof',
                kind: att.kind || 'payment_proof',
              });
            });
          } catch {
            // Skip if user lacks permission or payment detail unavailable
          }
        })
      );
      setPaymentAttachments(collected);
    }).catch(() => {});
  };

  useEffect(() => {
    if (id) dispatch(fetchPurchaseByIdThunk(id));
  }, [dispatch, id]);

  useEffect(() => {
    if (id && (purchase?.status === 'Approved' || purchase?.rawStatus === 'APPROVED')) {
      dispatch(fetchPurchaseReceiptSummaryThunk(id));
      loadPurchasePayments();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, id, purchase?.status, purchase?.rawStatus]);

  const vendor = purchase?.vendor || (purchase ? vendorsMap[purchase.vendorId] : null);

  const journalLines = useMemo(() => {
    if (purchase?.journalEntry?.lines?.length) {
      return purchase.journalEntry.lines.map((l) => ({
        accountId: l.accountId,
        accountName: l.account?.name || l.accountCode || 'Account',
        partyName: l.party?.name || vendor?.name,
        debitPaise: toPaise(l.debit),
        creditPaise: toPaise(l.credit),
      }));
    }
    return buildPurchaseJournal(purchase, vendor?.name);
  }, [purchase, vendor]);

  if (loading && !purchase) {
    return <div className="p-8 text-center text-xs text-muted">Loading purchase voucher...</div>;
  }

  if (!purchase) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-muted">Purchase voucher not found.</p>
        <Button className="mt-3" onClick={() => navigate('/purchases')}>Back to Purchases</Button>
      </div>
    );
  }

  const isDraftOrReturned = purchase.status === 'Draft' || purchase.status === 'Returned';
  const isPendingApproval = purchase.status === 'Pending Approval';

  const historyRequests = Array.isArray(purchase.approvalHistory) ? purchase.approvalHistory : [];
  const activeApproval =
    purchase.approvalInstance ||
    historyRequests.find((r) => r.status === 'PENDING') ||
    historyRequests[0] ||
    null;
  const expectedLevelNo = activeApproval?.currentLevelNo || undefined;

  const approvalSteps = activeApproval?.steps || [];
  const approvalActions = activeApproval?.actions || [];
  const currentStep = approvalSteps.find(
    (s) => s.status === 'PENDING' && (expectedLevelNo ? s.levelNo === expectedLevelNo : true)
  ) || null;

  const alreadyApprovedByMe = Boolean(
    currentUser?.id && (
      approvalSteps.some((s) => s.status === 'APPROVED' && (s.actedById === currentUser.id || s.actedBy?.id === currentUser.id)) ||
      approvalActions.some((a) => String(a.action || '').toUpperCase() === 'APPROVE' && (a.actorId === currentUser.id || a.actor?.id === currentUser.id))
    )
  );

  const isMyTurnToApprove = Boolean(
    isPendingApproval &&
    can('purchases.approve') &&
    !alreadyApprovedByMe &&
    (
      !currentStep ||
      currentUser?.roleCode === 'OW' ||
      !currentStep.approverRoleCode ||
      currentStep.approverRoleCode === currentUser?.roleCode
    )
  );

  const handleConfirm = async (reasonOrComment) => {
    setBusy(true);
    try {
      if (dialog === 'submit') {
        try {
          await dispatch(submitPurchaseThunk({ id: purchase.id })).unwrap();
        } catch (err) {
          if (err?.code === 'DUPLICATE_PURCHASE' || err?.status === 409) {
            setDialog('duplicateSubmit');
            return;
          }
          throw err;
        }
      } else if (dialog === 'duplicateSubmit') {
        await dispatch(submitPurchaseThunk({ id: purchase.id, confirmDuplicate: true })).unwrap();
      } else if (dialog === 'approve') {
        await dispatch(approvePurchaseThunk({ id: purchase.id, comment: reasonOrComment, expectedLevelNo })).unwrap();
      } else if (dialog === 'reject') {
        await dispatch(rejectPurchaseThunk({ id: purchase.id, comment: reasonOrComment, expectedLevelNo })).unwrap();
      } else if (dialog === 'return') {
        await dispatch(returnPurchaseForChangesThunk({ id: purchase.id, comment: reasonOrComment, expectedLevelNo })).unwrap();
      } else if (dialog === 'cancel') {
        await dispatch(cancelPurchaseThunk({ id: purchase.id, reason: reasonOrComment })).unwrap();
      }
      setDialog(null);
      dispatch(fetchPurchaseByIdThunk(purchase.id));
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Action failed.' }));
    } finally {
      setBusy(false);
    }
  };

  const handleClone = async () => {
    setBusy(true);
    try {
      const cloned = await dispatch(clonePurchaseThunk({ id: purchase.id })).unwrap();
      navigate(`/purchases/${cloned.id}/edit`);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to clone purchase.' }));
    } finally {
      setBusy(false);
    }
  };

  const handleUploadBill = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      await dispatch(uploadPurchaseAttachmentThunk({ purchaseId: purchase.id, file })).unwrap();
      dispatch(fetchPurchaseByIdThunk(purchase.id));
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Upload failed.' }));
    } finally {
      setBusy(false);
    }
  };

  const attachmentsList = purchase.attachments?.length
    ? purchase.attachments
    : purchase.billAttachment
    ? [purchase.billAttachment]
    : [];

  return (
    <div>
      <PageHeader
        title={purchase.voucherNumber}
        subtitle={`Vendor: ${vendor?.name || purchase.vendorId} • Date: ${formatDate(purchase.date)}${purchase.billNumber ? ` • Bill #${purchase.billNumber}` : ''}`}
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
            {canAny(['purchases.edit', 'purchases.update']) && isDraftOrReturned && (
              <Button variant="outline" size="sm" icon={LuPencil} onClick={() => navigate(`/purchases/${purchase.id}/edit`)}>Edit</Button>
            )}
            {canAny(['purchases.submit', 'purchases.create']) && isDraftOrReturned && (
              <Button size="sm" icon={LuSend} loading={busy} onClick={() => setDialog('submit')}>Submit</Button>
            )}
            {/* {can('purchases.create') && (
              <Button variant="outline" size="sm" icon={LuCopy} loading={busy} onClick={handleClone}>Clone</Button>
            )} */}
            {can('pickups.create') && purchase.status === 'Approved' && (
              <Button variant="outline" size="sm" icon={LuTruck} onClick={() => navigate(`/pickups/new?purchaseId=${purchase.id}`)}>
                Schedule Pickup
              </Button>
            )}
            {can('payments.create') && (purchase.status === 'Approved' || purchase.rawStatus === 'APPROVED') && purchase.paymentStatus !== 'PAID' && (
              <Button
                size="sm"
                icon={LuCreditCard}
                onClick={() => {
                  const paidFromPurchase = Number(
                    purchase.paidPaise ?? (purchase.paidAmount ? Math.round(Number(purchase.paidAmount) * 100) : 0)
                  );
                  const paidFromList = purchasePayments.reduce(
                    (s, p) => s + toPaise(p.amount || p.allocatedAmount || p.settledAmount || 0),
                    0
                  );
                  const remainingPaise =
                    purchase.balancePayable !== undefined && purchase.balancePayable !== null
                      ? toPaise(purchase.balancePayable)
                      : Math.max(0, Number(purchase.finalAmountPaise || 0) - Math.max(paidFromPurchase, paidFromList));
                  setPayAmountPaise(Math.max(0, remainingPaise));
                  setPayFiles([]);
                  setPayModal(true);
                }}
              >
                Record Payment
              </Button>
            )}
            {canAny(['notes.create', 'purchases.view']) && (purchase.status === 'Approved' || purchase.rawStatus === 'APPROVED') && (
              <Button
                variant="outline"
                size="sm"
                icon={LuScale}
                onClick={async () => {
                  try {
                    const wd = await salesFinanceService.fetchPurchaseWeightDifference(purchase.id);
                    setWeightDiff(wd);
                  } catch (err) {
                    dispatch(pushToast({ type: 'error', message: err?.message || 'Unable to compute weight difference.' }));
                  }
                }}
              >
                Weight Diff Note
              </Button>
            )}
            {isPendingApproval && alreadyApprovedByMe && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-success/35 bg-success/10 px-3 py-1.5 text-xs font-semibold text-success">
                <LuCircleCheck className="h-3.5 w-3.5" />
                Approved from your side
                {currentStep?.approverRoleName ? ` — waiting for ${currentStep.approverRoleName}` : ''}
              </span>
            )}
            {isPendingApproval && !alreadyApprovedByMe && !isMyTurnToApprove && currentStep?.approverRoleName && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-alt px-3 py-1.5 text-xs font-medium text-muted">
                Waiting for {currentStep.approverRoleName} approval
              </span>
            )}
            {isMyTurnToApprove && (
              <>
                <Button size="sm" icon={LuCircleCheck} onClick={() => setDialog('approve')}>Approve</Button>
                <Button variant="outline" size="sm" icon={LuCornerDownLeft} onClick={() => setDialog('return')}>Send Back</Button>
                <Button variant="danger" size="sm" icon={LuCircleX} onClick={() => setDialog('reject')}>Reject</Button>
              </>
            )}
            {canAny(['purchases.cancel', 'purchases.update', 'purchases.edit']) &&
              (purchase.status === 'Approved' || purchase.status === 'Draft' || purchase.status === 'Returned' || isPendingApproval) && (
                <Button variant="danger" size="sm" icon={LuBan} onClick={() => setDialog('cancel')}>Cancel Voucher</Button>
              )}
          </div>
        }
      />

      <div className="space-y-4">
        {/* Full-width unified purchase lines & receipt progress table */}
        <Card title="Purchased Grain & Pulses Lines & Receipt Progress">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface-alt">
                  <th className="p-2.5 text-left whitespace-nowrap">Variety</th>
                  <th className="p-2.5 text-left whitespace-nowrap">Category</th>
                  <th className="p-2.5 text-right whitespace-nowrap">Qty</th>
                  <th className="p-2.5 text-right whitespace-nowrap">Ordered (KG)</th>
                  <th className="p-2.5 text-right whitespace-nowrap">Delivered (KG)</th>
                  <th className="p-2.5 text-right whitespace-nowrap">Remaining (KG)</th>
                  <th className="p-2.5 text-right whitespace-nowrap">Rate (₹)</th>
                  <th className="p-2.5 text-right whitespace-nowrap">Amount</th>
                  <th className="p-2.5 text-right whitespace-nowrap" title="Voucher-level payment allocated proportionally across lines">Paid (₹)</th>
                  <th className="p-2.5 text-right whitespace-nowrap">Balance (₹)</th>
                  <th className="p-2.5 text-left whitespace-nowrap">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {(() => {
                  const allLines = purchase.lines || [];
                  const activeLines = allLines.filter((l) => !l.isFullyReturned);
                  const subtotalPaise = activeLines.reduce((s, l) => s + Number(l.effectiveAmountPaise ?? l.amountPaise ?? 0), 0);
                  const voucherPaidPaise = Number(
                    purchase.paidPaise ?? (purchase.paidAmount ? Math.round(Number(purchase.paidAmount) * 100) : 0)
                  );
                  const isFullyPaid = purchase.paymentStatus === 'Paid' || purchase.rawPaymentStatus === 'PAID';
                  const cappedPaid = Math.min(voucherPaidPaise, subtotalPaise);
                  const allocatedRows = activeLines.reduce(
                    (acc, l, idx) => {
                      const lineAmtPaise = Number(l.effectiveAmountPaise ?? l.amountPaise ?? 0);
                      let linePaidPaise = 0;
                      if (isFullyPaid) {
                        linePaidPaise = lineAmtPaise;
                      } else if (cappedPaid > 0 && subtotalPaise > 0) {
                        linePaidPaise =
                          idx === activeLines.length - 1
                            ? Math.max(0, Math.min(lineAmtPaise, cappedPaid - acc.allocated))
                            : Math.min(lineAmtPaise, Math.round((cappedPaid * lineAmtPaise) / subtotalPaise));
                      }
                      acc.items.push({ line: l, lineAmtPaise, linePaidPaise, lineBalPaise: Math.max(0, lineAmtPaise - linePaidPaise) });
                      acc.allocated += linePaidPaise;
                      return acc;
                    },
                    { items: [], allocated: 0 }
                  ).items;

                  if (allocatedRows.length === 0) {
                    return (
                      <tr>
                        <td colSpan={11} className="p-6 text-center text-muted">
                          All products on this purchase have been returned. Nothing left to pay.
                        </td>
                      </tr>
                    );
                  }

                  return allocatedRows.map(({ line: l, lineAmtPaise, linePaidPaise, lineBalPaise }) => {
                    const rl = (receiptSummary?.lines || []).find((r) => r.purchaseLineId === l.id);
                    const deliveredKg = rl ? Number(rl.deliveredActualWeightKg || 0).toFixed(3) : '—';
                    const remainingKg = rl ? Number(rl.remainingToPickWeightKg || 0).toFixed(3) : '—';
                    const hasPartialReturn = Number(l.returnedQuantity || 0) > 0;
                    const effQty = l.effectiveQuantity ?? l.quantity;
                    const effWtKg = l.effectiveWeightKg ?? l.weightKg;
                    return (
                      <tr key={l.id} className="hover:bg-surface-alt/40">
                        <td className="p-2.5 font-medium whitespace-nowrap">
                          {l.product?.name || l.productName}
                          {hasPartialReturn && (
                            <span className="ml-1.5 text-[10px] font-semibold text-warning">
                              (Returned {l.returnedQuantity} {l.unit})
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 text-muted whitespace-nowrap">{l.product?.category?.name || l.category || '—'}</td>
                        <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap">{effQty} {l.unit}</td>
                        <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap">{Number(effWtKg).toFixed(3)} KG</td>
                        <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap">{deliveredKg === '—' ? '—' : `${deliveredKg} KG`}</td>
                        <td className="p-2.5 text-right font-semibold tabular-nums-slashed whitespace-nowrap">{remainingKg === '—' ? '—' : `${remainingKg} KG`}</td>
                        <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap">{formatINR(l.ratePaise)}</td>
                        <td className="p-2.5 text-right font-bold tabular-nums-slashed whitespace-nowrap">{formatINR(lineAmtPaise)}</td>
                        <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap text-success font-medium">{formatINR(linePaidPaise)}</td>
                        <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap font-medium text-warning">{formatINR(lineBalPaise)}</td>
                        <td className="p-2.5 text-muted max-w-[180px] truncate" title={l.remarks || ''}>{l.remarks || '—'}</td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
              {(purchase.lines || []).filter((l) => !l.isFullyReturned).length > 0 && (() => {
                const activeLines = (purchase.lines || []).filter((l) => !l.isFullyReturned);
                const activeIds = new Set(activeLines.map((l) => l.id));
                const totalOrderedKg = activeLines.reduce((s, l) => s + Number(l.effectiveWeightKg ?? l.weightKg ?? 0), 0);
                const totalDeliveredKg = (receiptSummary?.lines || [])
                  .filter((r) => activeIds.has(r.purchaseLineId))
                  .reduce((s, r) => s + Number(r.deliveredActualWeightKg || 0), 0);
                const totalRemainingKg = (receiptSummary?.lines || [])
                  .filter((r) => activeIds.has(r.purchaseLineId))
                  .reduce((s, r) => s + Number(r.remainingToPickWeightKg || 0), 0);
                const totalAmtPaise = activeLines.reduce((s, l) => s + Number(l.effectiveAmountPaise ?? l.amountPaise ?? 0), 0);
                const voucherPaidPaise = Number(
                  purchase.paidPaise ?? (purchase.paidAmount ? Math.round(Number(purchase.paidAmount) * 100) : 0)
                );
                const isFullyPaid = purchase.paymentStatus === 'Paid' || purchase.rawPaymentStatus === 'PAID';
                const totalPaidShown = isFullyPaid ? totalAmtPaise : Math.min(voucherPaidPaise, totalAmtPaise);
                const totalBalShown = Math.max(0, totalAmtPaise - totalPaidShown);
                return (
                  <tfoot>
                    <tr className="border-t-2 border-border bg-surface-alt/70 font-bold">
                      <td className="p-2.5" colSpan={3}>Total ({activeLines.length} active line{activeLines.length === 1 ? '' : 's'})</td>
                      <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap">{totalOrderedKg.toFixed(3)} KG</td>
                      <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap">{receiptSummary ? `${totalDeliveredKg.toFixed(3)} KG` : '—'}</td>
                      <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap">{receiptSummary ? `${totalRemainingKg.toFixed(3)} KG` : '—'}</td>
                      <td className="p-2.5" />
                      <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap">{formatINR(totalAmtPaise)}</td>
                      <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap text-success">{formatINR(totalPaidShown)}</td>
                      <td className="p-2.5 text-right tabular-nums-slashed whitespace-nowrap text-warning">{formatINR(totalBalShown)}</td>
                      <td className="p-2.5" />
                    </tr>
                  </tfoot>
                );
              })()}
            </table>
          </div>

          {(() => {
            const returnedLines = (purchase.lines || []).filter((l) => Number(l.returnedQuantity || 0) > 0);
            if (returnedLines.length === 0) return null;
            return (
              <div className="mt-3 rounded-lg border border-warning/35 bg-warning/5 px-3 py-2.5 text-xs">
                <p className="font-bold text-main mb-1.5">
                  Returned Products (Removed from Payable)
                </p>
                <div className="space-y-1">
                  {returnedLines.map((l) => (
                    <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-muted">
                      <span>
                        <span className="font-medium text-main line-through">{l.product?.name || l.productName}</span>
                        {' — '}Returned {l.returnedQuantity} {l.unit} ({Number(l.returnedWeightKg || 0).toFixed(3)} KG)
                        {l.returnVouchers?.length > 0 && (
                          <span className="ml-1.5 text-[11px] font-semibold text-accent">
                            [{l.returnVouchers.join(', ')}]
                          </span>
                        )}
                      </span>
                      <span className="tabular-nums-slashed font-semibold text-warning">
                        −{formatINR(l.returnedAmountPaise)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-xs">
            <div className="flex flex-wrap gap-x-5 gap-y-1.5">
              <div><span className="text-muted">Loading:</span> <span className="tabular-nums-slashed font-medium">{formatINR(purchase.loadingPaise)}</span></div>
              <div><span className="text-muted">Transport:</span> <span className="tabular-nums-slashed font-medium">{formatINR(purchase.transportPaise)}</span></div>
              <div><span className="text-muted">Labour:</span> <span className="tabular-nums-slashed font-medium">{formatINR(purchase.labourPaise)}</span></div>
              <div><span className="text-muted">Commission:</span> <span className="tabular-nums-slashed font-medium">{formatINR(purchase.commissionPaise)}</span></div>
              <div><span className="text-muted">Other:</span> <span className="tabular-nums-slashed font-medium">{formatINR(purchase.otherExpensesPaise)}</span></div>
            </div>
            {(() => {
              const netTotalPaise = Number(purchase.finalAmountPaise || 0);
              const returnedTotalPaise = Number(purchase.returnedAmountPaise || 0);
              const paidTotalPaise = Number(purchase.paidPaise ?? Math.round(Number(purchase.paidAmount || 0) * 100));
              const effectiveTotalPaise = Math.max(0, netTotalPaise - returnedTotalPaise);
              const balanceDuePaise = Math.max(0, effectiveTotalPaise - paidTotalPaise);
              return (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-bold text-sm">
                  <div>
                    <span className="text-muted mr-1.5 text-xs font-medium">Total Bill:</span>
                    <span className="tabular-nums-slashed text-main">{formatINR(netTotalPaise)}</span>
                  </div>
                  {returnedTotalPaise > 0 && (
                    <div>
                      <span className="text-muted mr-1.5 text-xs font-medium">Returned:</span>
                      <span className="tabular-nums-slashed text-warning">−{formatINR(returnedTotalPaise)}</span>
                    </div>
                  )}
                  <div>
                    <span className="text-muted mr-1.5 text-xs font-medium">Paid:</span>
                    <span className="tabular-nums-slashed text-success">{formatINR(paidTotalPaise)}</span>
                  </div>
                  <div>
                    <span className="text-muted mr-1.5">Balance Payable:</span>
                    <span className={`tabular-nums-slashed ${balanceDuePaise > 0 ? 'text-accent' : 'text-success'}`}>
                      {formatINR(balanceDuePaise)}
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 space-y-4">
            <JournalEntryPreview
              entries={journalLines}
              title={purchase.journalEntry?.entryNumber ? `Accounting Summary (${purchase.journalEntry.entryNumber})` : 'Accounting Summary'}
            />

            <Card
              title="Linked Material Pickups"
              subtitle={`${pickups.length} pickup(s) linked to this purchase`}
              action={
                (purchase.status === 'Approved' || purchase.rawStatus === 'APPROVED') && can('pickups.create') && (
                  <Button size="xs" icon={LuTruck} onClick={() => navigate(`/pickups/new?purchaseId=${purchase.id}`)}>
                    Schedule Pickup
                  </Button>
                )
              }
            >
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
                        <span className="text-muted ml-2">
                          {pk.pickupPersonName || pk.pickupPerson} • {pk.vehicleNumber || 'No vehicle'}
                        </span>
                      </div>
                      <Badge status={pk.status} />
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {(purchase.status === 'Approved' || purchase.rawStatus === 'APPROVED') && (
              <Card title="Vendor Payments Against Purchase" subtitle={`${purchasePayments.length} settlement(s)`}>
                {purchasePayments.length === 0 ? (
                  <p className="text-xs text-muted">No vendor payments recorded against this purchase yet.</p>
                ) : (
                  <div className="space-y-2">
                    {purchasePayments.map((s) => (
                      <div key={s.id} className="flex items-center justify-between rounded-lg border border-border p-2.5 text-xs">
                        <div>
                          <span className="font-bold">{s.payment?.paymentNumber || s.sourceNumber || 'Payment'}</span>
                          <span className="text-muted ml-2">{formatDate(s.payment?.paymentDate || s.settledAt)} • {s.payment?.paymentMode || ''}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold tabular-nums-slashed">{formatINR(toPaise(s.amount || s.allocatedAmount))}</span>
                          <Badge status={s.payment?.status || 'Approved'} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )}
          </div>

          <div className="space-y-4">
            <Card
              title="Purchase Attachments"
              className="text-xs"
              action={
                canAny(['purchases.edit', 'purchases.update']) && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      className="hidden"
                      onChange={handleUploadBill}
                    />
                    <Button
                      size="xs"
                      variant="outline"
                      icon={LuUpload}
                      loading={busy}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Upload Bill
                    </Button>
                  </>
                )
              }
            >
              <div className="[&_img]:max-h-28 [&_.grid]:grid-cols-1">
                <AttachmentViewer
                  attachments={[...attachmentsList, ...paymentAttachments]}
                  emptyText="No vendor bill or payment proof attached."
                  customGetUrl={(att) =>
                    att._paymentId
                      ? salesFinanceService.getPaymentAttachmentUrl(att._paymentId, att.id)
                      : dispatch(downloadPurchaseAttachmentThunk({ purchaseId: purchase.id, attachmentId: att.id })).unwrap()
                  }
                  onDelete={
                    canAny(['purchases.edit', 'purchases.update'])
                      ? async (att) => {
                          if (att._paymentId) {
                            await salesFinanceService.deletePaymentAttachment(att._paymentId, att.id);
                            loadPurchasePayments();
                          } else {
                            await dispatch(
                              deletePurchaseAttachmentThunk({ purchaseId: purchase.id, attachmentId: att.id })
                            ).unwrap();
                          }
                        }
                      : undefined
                  }
                />
              </div>
            </Card>

            <Card title="Approval & Audit Trail">
              <ApprovalTimeline record={purchase} />
            </Card>
          </div>
        </div>
      </div>

      <Modal open={payModal} onClose={() => setPayModal(false)} title={`Record Vendor Payment — ${purchase.voucherNumber}`} size="lg">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!(payAmountPaise > 0)) return;
            const payCheck = validatePaymentDetails(payDetails);
            if (!payCheck.valid) {
              dispatch(pushToast({ type: 'error', title: 'Invalid Payment Details', message: payCheck.firstError }));
              return;
            }
            setBusy(true);
            try {
              const isCash = String(payDetails.mode || '').toUpperCase() === 'CASH';
              const createdPayment = await salesFinanceService.recordPurchasePayment(purchase.id, {
                paymentDate: payDate,
                amount: (payAmountPaise / 100).toFixed(2),
                paymentMode: salesFinanceService.toApiMode(payDetails.mode),
                companyBankAccountId: payDetails.companyBankAccountId || payDetails.bankAccountId || null,
                transactionId: payDetails.transactionId?.trim() || null,
                rrn: payDetails.rrn?.trim() || null,
                utr: payDetails.utr?.trim() || null,
                remarks: payDetails.remarks?.trim() || `Payment for ${purchase.voucherNumber}`,
                submit: true,
              });
              const paymentId = createdPayment?.id || createdPayment?.payment?.id;
              if (!isCash && paymentId && payFiles.length > 0) {
                for (const f of payFiles) {
                  try {
                    await salesFinanceService.uploadPaymentAttachment(paymentId, f, 'payment_proof');
                  } catch {
                    // Payment succeeded; report attachment failure separately below
                    dispatch(pushToast({ type: 'warning', title: 'Attachment Upload Failed', message: `Could not upload ${f.name}.` }));
                  }
                }
              }
              setPayFiles([]);
              setPayModal(false);
              loadPurchasePayments();
              dispatch(fetchPurchaseByIdThunk(purchase.id));
              dispatch(pushToast({ type: 'success', title: 'Vendor Payment Recorded', message: `${formatINR(payAmountPaise)} saved.` }));
            } catch (err) {
              dispatch(pushToast({ type: 'error', title: 'Payment Failed', message: err?.message }));
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Payment Date" required type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
            <MoneyInput label="Payment Amount" required valuePaise={payAmountPaise} onChangePaise={setPayAmountPaise} />
          </div>
          <PaymentDetailsForm
            value={payDetails}
            onChange={(next) => {
              if (String(next?.mode || '').toUpperCase() === 'CASH') {
                setPayFiles([]);
              }
              setPayDetails(next);
            }}
          />
          {String(payDetails.mode || '').toUpperCase() !== 'CASH' && (
            <div className="space-y-1.5 rounded-xl border border-dashed border-border bg-surface-alt/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-main">Payment Proof Attachment (PDF / Image)</p>
                  <p className="text-[11px] text-muted">Optional — upload bank receipt, screenshot, or PDF proof (JPG, PNG, PDF)</p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-semibold text-main hover:border-accent hover:text-accent transition-colors">
                  <span>Choose File(s)</span>
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || []);
                      if (picked.length > 0) {
                        setPayFiles((prev) => [...prev, ...picked]);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {payFiles.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {payFiles.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs">
                      <span className="truncate font-medium text-main">{f.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10.5px] text-muted">{(f.size / 1024).toFixed(1)} KB</span>
                        <button
                          type="button"
                          onClick={() => setPayFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-[11px] font-semibold text-danger hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPayModal(false)}>Cancel</Button>
            <Button type="submit" loading={busy}>Record Payment</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(weightDiff)} onClose={() => setWeightDiff(null)} title="Pickup Weight Difference Prefill" size="md">
        {weightDiff && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded border border-border p-3 bg-surface-alt/40">
              <p><strong>Ordered KG:</strong> {weightDiff.totalOrderedWeightKg ?? '—'}</p>
              <p><strong>Delivered KG:</strong> {weightDiff.totalDeliveredWeightKg ?? '—'}</p>
              <p><strong>Shortage / Variance KG:</strong> {weightDiff.shortageWeightKg ?? weightDiff.varianceKg ?? '0'}</p>
              <p><strong>Suggested Debit Amount:</strong> {formatINR(toPaise(weightDiff.suggestedTaxableAmount || weightDiff.suggestedAmount || 0))}</p>
            </div>
            {toPaise(weightDiff.suggestedTaxableAmount || weightDiff.suggestedAmount || 0) > 0 ? (
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setWeightDiff(null)}>Close</Button>
                {can('notes.create') && (
                  <Button
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await salesFinanceService.createNote({
                          noteType: 'PURCHASE_DEBIT',
                          noteDate: new Date().toISOString().slice(0, 10),
                          partyId: purchase.vendorId,
                          purchaseId: purchase.id,
                          reasonCategory: 'WEIGHT_DIFFERENCE',
                          reason: weightDiff.suggestedReason || `Weight shortage variance on ${purchase.voucherNumber}`,
                          taxableAmount: String(weightDiff.suggestedTaxableAmount || weightDiff.suggestedAmount),
                          gstRate: 0,
                          submit: true,
                        });
                        setWeightDiff(null);
                        dispatch(pushToast({ type: 'success', title: 'Debit Note Created', message: `Weight difference note posted for ${purchase.voucherNumber}` }));
                      } catch (err) {
                        dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to create debit note' }));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Create Purchase Debit Note
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-muted">No billable weight shortage detected across delivered pickups.</p>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(dialog)}
        onClose={() => setDialog(null)}
        onConfirm={handleConfirm}
        loading={busy}
        title={
          dialog === 'submit'
            ? 'Submit Purchase for Approval'
            : dialog === 'duplicateSubmit'
            ? 'Confirm Possible Duplicate'
            : dialog === 'approve'
            ? 'Approve Purchase'
            : dialog === 'return'
            ? 'Send Back for Changes'
            : dialog === 'reject'
            ? 'Reject Purchase'
            : 'Cancel Purchase Voucher'
        }
        message={
          dialog === 'submit'
            ? `Submit ${purchase.voucherNumber} (${formatINR(purchase.finalAmountPaise)}) into the approval chain?`
            : dialog === 'duplicateSubmit'
            ? 'A similar purchase exists for this vendor/bill/date. Submit anyway?'
            : dialog === 'approve'
            ? `Approve ${purchase.voucherNumber} for ${formatINR(purchase.finalAmountPaise)}?`
            : dialog === 'return'
            ? `Send ${purchase.voucherNumber} back to the creator for edits?`
            : dialog === 'reject'
            ? `Reject ${purchase.voucherNumber}?`
            : `Cancel ${purchase.voucherNumber}? This posts a reversing journal entry if already approved.`
        }
        confirmLabel={
          dialog === 'submit' || dialog === 'duplicateSubmit'
            ? 'Submit'
            : dialog === 'approve'
            ? 'Approve Purchase'
            : dialog === 'return'
            ? 'Send Back'
            : dialog === 'reject'
            ? 'Reject'
            : 'Cancel Voucher'
        }
        confirmVariant={dialog === 'reject' || dialog === 'cancel' ? 'danger' : 'primary'}
        requireReason={dialog === 'reject' || dialog === 'return' || dialog === 'cancel'}
      />
    </div>
  );
}
