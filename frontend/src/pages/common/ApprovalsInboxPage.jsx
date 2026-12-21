import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuCircleCheck, LuCircleX, LuCornerDownLeft, LuEye, LuRefreshCw } from 'react-icons/lu';
import { vendorsSelectors, customersSelectors } from '@/store/slices/mastersSlice';
import {
  fetchApprovalInboxThunk,
  fetchApprovalInboxCountThunk,
  fetchApprovalHistoryThunk,
} from '@/store/thunks/approvalThunks';
import {
  approvePurchaseThunk,
  rejectPurchaseThunk,
  returnPurchaseForChangesThunk,
  approvePurchaseReturnThunk,
  rejectPurchaseReturnThunk,
  returnPurchaseReturnForChangesThunk,
} from '@/store/thunks/purchaseThunks';
import {
  approveAdjustmentThunk,
  rejectAdjustmentThunk,
  returnAdjustmentThunk,
} from '@/store/thunks/inventoryThunks';
import { fetchImportBatchesThunk } from '@/store/thunks/purchaseImportThunks';
import {
  approveReceiptThunk,
  approvePaymentThunk,
  approveExpenseThunk,
} from '@/store/thunks/salesFinanceThunks';
import { pushToast } from '@/store/actions';
import { formatINR, formatDate, formatDateTime, toPaise } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import DataTable from '@/components/shared/DataTable';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import Modal from '@/components/ui/Modal';

const COL_OPTS = {
  cellClass: '!px-2 py-2.5 text-[13px] whitespace-nowrap align-middle',
  headClass: '!px-2 py-2.5 text-[13px] whitespace-nowrap',
};
const ACTION_BTN_CLASS = '!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5';
const TABLE_SCROLL_CLASS = 'overflow-x-auto';

const inboxCol = (col) => alignCol(col, COL_OPTS);

export default function ApprovalsInboxPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can, canAny } = usePermission();

  const inbox = useSelector((state) => state.approvals.inbox);
  const inboxCount = useSelector((state) => state.approvals.inboxCount);
  const history = useSelector((state) => state.approvals.history);
  const loading = useSelector((state) => state.approvals.loading);
  const batches = useSelector((state) => state.purchaseImports.batches);

  const receipts = useSelector((state) => state.salesFinance.receipts.filter((r) => r.status === 'Pending Approval'));
  const payments = useSelector((state) => state.salesFinance.payments.filter((p) => p.status === 'Pending Approval'));
  const expenses = useSelector((state) => state.salesFinance.expenses.filter((e) => e.status === 'Pending Approval'));

  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const customersMap = useSelector(customersSelectors.selectEntities);

  const [tab, setTab] = useState(can('purchases.approve') ? 'purchases' : 'returns');
  const [commentDialog, setCommentDialog] = useState(null); // { mode: 'reject'|'return', item }
  const [approveDialog, setApproveDialog] = useState(null);
  const [busy, setBusy] = useState(false);

  const refreshInbox = () => {
    dispatch(fetchApprovalInboxThunk({ pageSize: 100 }));
    dispatch(fetchApprovalInboxCountThunk());
    dispatch(fetchApprovalHistoryThunk({ pageSize: 50 }));
    if (canAny(['imports.approve', 'imports.purchases.approve', 'imports.purchases.view'])) {
      dispatch(fetchImportBatchesThunk({ pageSize: 50 }));
    }
  };

  useEffect(() => {
    refreshInbox();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  const purchaseItems = useMemo(() => inbox.filter((i) => i.entityType === 'PURCHASE'), [inbox]);
  const returnItems = useMemo(() => inbox.filter((i) => i.entityType === 'PURCHASE_RETURN'), [inbox]);
  const adjustmentItems = useMemo(() => inbox.filter((i) => i.entityType === 'STOCK_ADJUSTMENT'), [inbox]);
  const importReviewFiles = useMemo(() => {
    const out = [];
    (batches || []).forEach((b) => {
      (b.files || []).forEach((f) => {
        if (f.rawStatus === 'READY_FOR_REVIEW' || f.rawStatus === 'NEEDS_MAPPING' || f.rawStatus === 'PARTIALLY_APPROVED') {
          out.push(f);
        }
      });
    });
    return out;
  }, [batches]);

  const tabItems = useMemo(() => {
    const items = [];
    if (can('purchases.approve')) {
      items.push({
        key: 'purchases',
        label: 'Purchases',
        count: inboxCount?.byEntityType?.PURCHASE ?? purchaseItems.length,
      });
    }
    if (canAny(['purchases.return.approve', 'purchases.approve'])) {
      items.push({
        key: 'returns',
        label: 'Purchase Returns',
        count: inboxCount?.byEntityType?.PURCHASE_RETURN ?? returnItems.length,
      });
    }
    if (can('inventory.adjustment.approve')) {
      items.push({
        key: 'adjustments',
        label: 'Stock Adjustments',
        count: inboxCount?.byEntityType?.STOCK_ADJUSTMENT ?? adjustmentItems.length,
      });
    }
    if (canAny(['imports.approve', 'imports.purchases.approve'])) {
      items.push({ key: 'imports', label: 'Excel Batches', count: importReviewFiles.length });
    }
    if (can('receipts.approve')) items.push({ key: 'receipts', label: 'Receipts', count: receipts.length });
    if (can('payments.approve')) items.push({ key: 'payments', label: 'Payments', count: payments.length });
    if (can('expenses.approve')) items.push({ key: 'expenses', label: 'Expenses', count: expenses.length });
    items.push({ key: 'history', label: 'Decision History', count: history.length });
    return items;
  }, [can, canAny, inboxCount, purchaseItems.length, returnItems.length, adjustmentItems.length, importReviewFiles.length, receipts.length, payments.length, expenses.length, history.length]);

  const activeTab = tabItems.some((t) => t.key === tab) ? tab : tabItems[0]?.key;

  const handleApproveItem = async (item) => {
    setBusy(true);
    try {
      const levelNo = item.levelNo ?? item.currentLevelNo;
      if (item.entityType === 'PURCHASE') {
        await dispatch(approvePurchaseThunk({ id: item.entityId, expectedLevelNo: levelNo })).unwrap();
      } else if (item.entityType === 'PURCHASE_RETURN') {
        await dispatch(approvePurchaseReturnThunk({ id: item.entityId, expectedLevelNo: levelNo })).unwrap();
      } else if (item.entityType === 'STOCK_ADJUSTMENT') {
        await dispatch(approveAdjustmentThunk({ id: item.entityId, expectedLevelNo: levelNo })).unwrap();
      }
      setApproveDialog(null);
      refreshInbox();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Approval failed.' }));
    } finally {
      setBusy(false);
    }
  };

  const handleDialogConfirm = async (comment) => {
    if (!commentDialog?.item) return;
    const { mode, item } = commentDialog;
    setBusy(true);
    try {
      const levelNo = item.levelNo ?? item.currentLevelNo;
      if (item.entityType === 'PURCHASE') {
        if (mode === 'reject') {
          await dispatch(rejectPurchaseThunk({ id: item.entityId, comment, expectedLevelNo: levelNo })).unwrap();
        } else {
          await dispatch(returnPurchaseForChangesThunk({ id: item.entityId, comment, expectedLevelNo: levelNo })).unwrap();
        }
      } else if (item.entityType === 'PURCHASE_RETURN') {
        if (mode === 'reject') {
          await dispatch(rejectPurchaseReturnThunk({ id: item.entityId, comment, expectedLevelNo: levelNo })).unwrap();
        } else {
          await dispatch(returnPurchaseReturnForChangesThunk({ id: item.entityId, comment, expectedLevelNo: levelNo })).unwrap();
        }
      } else if (item.entityType === 'STOCK_ADJUSTMENT') {
        if (mode === 'reject') {
          await dispatch(rejectAdjustmentThunk({ id: item.entityId, comment, expectedLevelNo: levelNo })).unwrap();
        } else {
          await dispatch(returnAdjustmentThunk({ id: item.entityId, comment, expectedLevelNo: levelNo })).unwrap();
        }
      }
      setCommentDialog(null);
      setApproveDialog(null);
      refreshInbox();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Action failed.' }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Approvals Inbox"
        subtitle={`Pending financial vouchers and uploaded Excel batches requiring authorization (${inboxCount?.total ?? inbox.length} active)`}
        actions={
          <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={refreshInbox}>
            Refresh
          </Button>
        }
      />

      <Tabs tabs={tabItems} activeTab={activeTab} onChange={setTab} className="mb-4" />

      {activeTab === 'purchases' && (
        <DataTable
          data={purchaseItems}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'documentNumber', label: 'Voucher #', render: (r) => <span className="font-bold">{r.voucherNumber || r.documentNumber || r.summary?.voucherNumber || r.entity?.voucherNumber || '—'}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.documentDate || r.summary?.documentDate || r.entity?.purchaseDate || r.waitingSince || r.submittedAt) }),
            inboxCol({ key: 'party', label: 'Vendor', render: (r) => renderTruncated(r.vendorName || r.summary?.vendorName || r.entity?.vendor?.name || r.partyName || '—', 'max-w-[140px] xl:max-w-[220px]') }),
            inboxCol({ key: 'level', label: 'Level', render: (r) => `L${r.levelNo || r.currentLevelNo || 1} / ${r.totalLevels || 1}` }),
            inboxCol({ key: 'amount', label: 'Final Amount', align: 'right', cellClassName: 'font-medium tabular-nums-slashed', render: (r) => formatINR(toPaise(r.amountAtSubmit || r.summary?.amount || r.amount || r.entity?.netPayable || 0)) }),
            inboxCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.summary?.status || r.status || 'PENDING_APPROVAL'} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center justify-end gap-1">
                  <Button size="xs" variant="ghost" className={ACTION_BTN_CLASS} icon={LuEye} onClick={() => navigate(`/purchases/${r.entityId}`)}>View</Button>
                  <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} disabled={busy} onClick={() => setApproveDialog(r)}>Approve</Button>
                  <Button size="xs" variant="outline" className={ACTION_BTN_CLASS} icon={LuCornerDownLeft} onClick={() => setCommentDialog({ mode: 'return', item: r })}>Return</Button>
                  <Button size="xs" variant="danger" className={ACTION_BTN_CLASS} icon={LuCircleX} onClick={() => setCommentDialog({ mode: 'reject', item: r })}>Reject</Button>
                </div>
              ),
            }),
          ]}
        />
      )}

      {activeTab === 'returns' && (
        <DataTable
          data={returnItems}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'documentNumber', label: 'Return #', render: (r) => <span className="font-bold">{r.voucherNumber || r.documentNumber || r.summary?.voucherNumber || r.entity?.voucherNumber || '—'}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.documentDate || r.summary?.documentDate || r.entity?.returnDate || r.waitingSince || r.submittedAt) }),
            inboxCol({ key: 'party', label: 'Vendor', render: (r) => renderTruncated(r.vendorName || r.summary?.vendorName || r.entity?.purchase?.vendor?.name || r.partyName || '—', 'max-w-[140px] xl:max-w-[220px]') }),
            inboxCol({ key: 'amount', label: 'Return Amount', align: 'right', cellClassName: 'font-medium tabular-nums-slashed', render: (r) => formatINR(toPaise(r.amountAtSubmit || r.summary?.amount || r.amount || r.entity?.netAmount || 0)) }),
            inboxCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.summary?.status || r.status || 'PENDING_APPROVAL'} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center justify-end gap-1">
                  <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} disabled={busy} onClick={() => setApproveDialog(r)}>Approve</Button>
                  <Button size="xs" variant="outline" className={ACTION_BTN_CLASS} icon={LuCornerDownLeft} onClick={() => setCommentDialog({ mode: 'return', item: r })}>Return</Button>
                  <Button size="xs" variant="danger" className={ACTION_BTN_CLASS} icon={LuCircleX} onClick={() => setCommentDialog({ mode: 'reject', item: r })}>Reject</Button>
                </div>
              ),
            }),
          ]}
        />
      )}

      {activeTab === 'adjustments' && (
        <DataTable
          data={adjustmentItems}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'documentNumber', label: 'Adj #', render: (r) => <span className="font-bold">{r.voucherNumber || r.documentNumber || r.summary?.voucherNumber || r.entity?.voucherNumber || '—'}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.documentDate || r.summary?.documentDate || r.entity?.documentDate || r.waitingSince || r.submittedAt) }),
            inboxCol({ key: 'warehouse', label: 'Godown', render: (r) => r.summary?.warehouseName || r.entity?.warehouseName || '—' }),
            inboxCol({ key: 'direction', label: 'Dir', render: (r) => r.summary?.direction || r.entity?.direction || '—' }),
            inboxCol({ key: 'weight', label: 'Weight (KG)', align: 'right', cellClassName: 'font-medium tabular-nums-slashed', render: (r) => `${r.summary?.totalWeightKg || r.entity?.totalWeightKg || r.amountAtSubmit || r.amount || '0'} KG` }),
            inboxCol({ key: 'level', label: 'Level', render: (r) => `L${r.levelNo || r.currentLevelNo || 1} / ${r.totalLevels || 1}` }),
            inboxCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.summary?.status || r.status || 'PENDING_APPROVAL'} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center justify-end gap-1">
                  <Button size="xs" variant="ghost" className={ACTION_BTN_CLASS} icon={LuEye} onClick={() => navigate('/inventory/adjustments')}>View</Button>
                  <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} disabled={busy} onClick={() => setApproveDialog(r)}>Approve</Button>
                  <Button size="xs" variant="outline" className={ACTION_BTN_CLASS} icon={LuCornerDownLeft} onClick={() => setCommentDialog({ mode: 'return', item: r })}>Return</Button>
                  <Button size="xs" variant="danger" className={ACTION_BTN_CLASS} icon={LuCircleX} onClick={() => setCommentDialog({ mode: 'reject', item: r })}>Reject</Button>
                </div>
              ),
            }),
          ]}
        />
      )}

      {activeTab === 'imports' && (
        <DataTable
          data={importReviewFiles}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'fileName', label: 'Excel File', render: (r) => <span title={r.fileName} className="block max-w-[240px] xl:max-w-[360px] truncate font-bold">{r.fileName}</span> }),
            inboxCol({ key: 'totalRows', label: 'Rows', align: 'right', render: (r) => r.totalRows || 0 }),
            inboxCol({ key: 'validRows', label: 'Valid', align: 'right', render: (r) => r.validRows || 0 }),
            inboxCol({ key: 'errorRows', label: 'Errors', align: 'right', render: (r) => r.errorRows || 0 }),
            inboxCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <Button size="xs" className={ACTION_BTN_CLASS} icon={LuEye} onClick={() => navigate(r.rawStatus === 'NEEDS_MAPPING' ? `/purchase-imports/${r.id}/mapping` : `/purchase-imports/${r.id}/review`)}>
                  Open Review
                </Button>
              ),
            }),
          ]}
        />
      )}

      {activeTab === 'receipts' && (
        <DataTable
          data={receipts}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'receiptNumber', label: 'Receipt #', render: (r) => <span className="font-bold">{r.receiptNumber}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
            inboxCol({ key: 'customerId', label: 'Customer', render: (r) => renderTruncated(customersMap[r.customerId]?.name || r.customerId, 'max-w-[120px] lg:max-w-[130px] xl:max-w-[220px]') }),
            inboxCol({ key: 'mode', label: 'Mode' }),
            inboxCol({ key: 'amountPaise', label: 'Amount', align: 'right', cellClassName: 'font-medium', render: (r) => formatINR(r.amountPaise) }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center justify-end gap-1">
                  <Button size="xs" variant="ghost" className={ACTION_BTN_CLASS} icon={LuEye} onClick={() => navigate(`/receipts/${r.id}`)}>Inspect</Button>
                  <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} onClick={() => dispatch(approveReceiptThunk(r.id))}>Approve</Button>
                </div>
              ),
            }),
          ]}
        />
      )}

      {activeTab === 'payments' && (
        <DataTable
          data={payments}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'voucherNumber', label: 'Payment #', render: (r) => <span className="font-bold">{r.voucherNumber}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
            inboxCol({ key: 'paymentType', label: 'Type' }),
            inboxCol({
              key: 'partyId',
              label: 'Party',
              render: (r) => renderTruncated((r.partyType === 'customer' ? customersMap[r.partyId]?.name : vendorsMap[r.partyId]?.name) || r.partyId, 'max-w-[120px] lg:max-w-[130px] xl:max-w-[220px]'),
            }),
            inboxCol({ key: 'amountPaise', label: 'Amount', align: 'right', cellClassName: 'font-medium', render: (r) => formatINR(r.amountPaise) }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} onClick={() => dispatch(approvePaymentThunk(r.id))}>Approve</Button>,
            }),
          ]}
        />
      )}

      {activeTab === 'expenses' && (
        <DataTable
          data={expenses}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'voucherNumber', label: 'Expense #', render: (r) => <span className="font-bold">{r.voucherNumber}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
            inboxCol({ key: 'category', label: 'Category', render: (r) => renderTruncated(r.category, 'max-w-[120px] lg:max-w-[130px] xl:max-w-[220px]') }),
            inboxCol({ key: 'payeeName', label: 'Payee', render: (r) => renderTruncated(r.payeeName, 'max-w-[120px] lg:max-w-[130px] xl:max-w-[220px]') }),
            inboxCol({ key: 'amountPaise', label: 'Amount', align: 'right', cellClassName: 'font-medium', render: (r) => formatINR(r.amountPaise) }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} onClick={() => dispatch(approveExpenseThunk(r.id))}>Approve</Button>,
            }),
          ]}
        />
      )}

      {activeTab === 'history' && (
        <DataTable
          data={history}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'actedAt', label: 'Date / Time', cellClassName: 'tabular-nums-slashed', render: (r) => formatDateTime(r.actedAt || r.createdAt) }),
            inboxCol({ key: 'entityType', label: 'Module', render: (r) => r.instance?.entityType || r.entityType || '—' }),
            inboxCol({ key: 'documentNumber', label: 'Document #', render: (r) => <span className="font-bold">{r.documentNumber || r.instance?.documentNumber || '—'}</span> }),
            inboxCol({ key: 'action', label: 'Decision', render: (r) => <Badge status={r.action || r.decision} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({ key: 'actor', label: 'Acted By', render: (r) => r.actor?.name || r.actorId || '—' }),
            inboxCol({ key: 'comment', label: 'Comment', render: (r) => renderTruncated(r.comment || '—', 'max-w-[160px] xl:max-w-[260px]') }),
          ]}
        />
      )}

      <ConfirmDialog
        open={Boolean(commentDialog)}
        onClose={() => setCommentDialog(null)}
        onConfirm={handleDialogConfirm}
        loading={busy}
        title={
          commentDialog?.mode === 'reject'
            ? `Reject ${commentDialog?.item?.voucherNumber || commentDialog?.item?.documentNumber || 'Voucher'}`
            : `Return ${commentDialog?.item?.voucherNumber || commentDialog?.item?.documentNumber || 'Voucher'} for Changes`
        }
        message="Please provide a clear reason/comment (at least 3 characters)."
        confirmLabel={commentDialog?.mode === 'reject' ? 'Reject' : 'Send Back'}
        confirmVariant={commentDialog?.mode === 'reject' ? 'danger' : 'primary'}
        requireReason
      />

      <Modal
        open={Boolean(approveDialog)}
        onClose={() => !busy && setApproveDialog(null)}
        title={`Confirm Approval — ${approveDialog?.voucherNumber || approveDialog?.documentNumber || approveDialog?.summary?.voucherNumber || 'Entry'}`}
        size="lg"
      >
        {approveDialog && (() => {
          const lvl = approveDialog.levelNo || approveDialog.currentLevelNo || 1;
          const totalLvl = approveDialog.totalLevels || 1;
          const isFinal = lvl >= totalLvl;
          const isAdj = approveDialog.entityType === 'STOCK_ADJUSTMENT';
          return (
            <div className="space-y-4 text-xs">
              <div className="rounded-lg border border-accent/30 bg-accent-soft/20 p-3 leading-relaxed">
                <p className="font-semibold text-accent mb-1">What happens when you approve?</p>
                <p className="font-medium text-ink/90">
                  {isFinal
                    ? `This is the final approval (Level ${lvl} of ${totalLvl}). Confirming will immediately mark this entry as POSTED and update ${isAdj ? 'godown stock balances' : 'inventory & accounting ledgers'}.`
                    : `This approves Level ${lvl} of ${totalLvl}. After your confirmation, it will move to the next approval level before posting.`}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-border bg-surface-alt p-3">
                <div>
                  <span className="text-muted block">Document #</span>
                  <span className="font-bold text-ink">{approveDialog.voucherNumber || approveDialog.documentNumber || approveDialog.summary?.voucherNumber || '—'}</span>
                </div>
                <div>
                  <span className="text-muted block">Date</span>
                  <span className="font-medium text-ink tabular-nums-slashed">
                    {formatDate(approveDialog.documentDate || approveDialog.summary?.documentDate || approveDialog.waitingSince)}
                  </span>
                </div>
                <div>
                  <span className="text-muted block">{isAdj ? 'Godown' : 'Vendor'}</span>
                  <span className="font-medium text-ink">
                    {isAdj ? (approveDialog.summary?.warehouseName || '—') : (approveDialog.vendorName || approveDialog.summary?.vendorName || '—')}
                  </span>
                </div>
                <div>
                  <span className="text-muted block">{isAdj ? 'Weight & Direction' : 'Final Amount'}</span>
                  <span className="font-bold text-ink tabular-nums-slashed">
                    {isAdj
                      ? `${approveDialog.summary?.totalWeightKg || approveDialog.amountAtSubmit || 0} KG (${approveDialog.summary?.direction || '—'})`
                      : formatINR(toPaise(approveDialog.amountAtSubmit || approveDialog.summary?.amount || 0))}
                  </span>
                </div>
                <div>
                  <span className="text-muted block">Requested By</span>
                  <span className="font-medium text-ink">{approveDialog.requestedBy?.name || '—'}</span>
                </div>
                <div>
                  <span className="text-muted block">Approval Rule</span>
                  <span className="font-medium text-ink">
                    {approveDialog.policyName
                      ? approveDialog.policyName
                          .replace(/\s*<=\s*/g, ' up to ')
                          .replace(/\s*>\s*/g, ' above ')
                          .replace(/\s*->\s*/g, ', then ')
                      : `Level ${lvl} of ${totalLvl}`}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button variant="outline" size="sm" disabled={busy} onClick={() => setApproveDialog(null)}>
                  Cancel
                </Button>
                <Button size="sm" icon={LuCircleCheck} loading={busy} onClick={() => handleApproveItem(approveDialog)}>
                  Confirm Approve
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
