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
import { insightService } from '@/services/insightService';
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
  rejectReceiptThunk,
  approvePaymentThunk,
  rejectPaymentThunk,
  approveExpenseThunk,
  rejectExpenseThunk,
  approveSalesInvoiceThunk,
  rejectSalesInvoiceThunk,
  returnSalesInvoiceThunk,
  fetchReceiptsThunk,
  fetchPaymentsThunk,
  fetchExpensesThunk,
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

  const receipts = useSelector((state) => state.salesFinance.receipts.filter((r) => r.rawStatus === 'PENDING_APPROVAL' || r.status === 'Pending Approval'));
  const payments = useSelector((state) => state.salesFinance.payments.filter((p) => p.rawStatus === 'PENDING_APPROVAL' || p.status === 'Pending Approval'));
  const expenses = useSelector((state) => state.salesFinance.expenses.filter((e) => e.rawStatus === 'PENDING_APPROVAL' || e.status === 'Pending Approval'));
  const salesInvoiceItems = useMemo(() => inbox.filter((i) => i.entityType === 'SALES_INVOICE'), [inbox]);

  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const customersMap = useSelector(customersSelectors.selectEntities);

  const [tab, setTab] = useState(can('purchases.approve') ? 'purchases' : 'returns');
  const [commentDialog, setCommentDialog] = useState(null); // { mode: 'reject'|'return', item }
  const [pendingSummary, setPendingSummary] = useState(null);
  const [busy, setBusy] = useState(false);

  const refreshInbox = () => {
    dispatch(fetchApprovalInboxThunk({ pageSize: 100 }));
    dispatch(fetchApprovalInboxCountThunk());
    dispatch(fetchApprovalHistoryThunk({ pageSize: 50 }));
    insightService.getPendingApprovalSummary().then(setPendingSummary).catch(() => {});
    if (canAny(['imports.approve', 'imports.purchases.approve', 'imports.purchases.view'])) {
      dispatch(fetchImportBatchesThunk({ pageSize: 50 }));
    }
    if (can('receipts.approve')) dispatch(fetchReceiptsThunk({ status: 'PENDING_APPROVAL', pageSize: 50 }));
    if (can('payments.approve')) dispatch(fetchPaymentsThunk({ status: 'PENDING_APPROVAL', pageSize: 50 }));
    if (can('expenses.approve')) dispatch(fetchExpensesThunk({ status: 'PENDING_APPROVAL', pageSize: 50 }));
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
    if (can('receipts.approve')) items.push({ key: 'receipts', label: 'Receipts', count: inboxCount?.byEntityType?.RECEIPT ?? receipts.length });
    if (can('payments.approve')) items.push({ key: 'payments', label: 'Payments', count: inboxCount?.byEntityType?.PAYMENT ?? payments.length });
    if (can('expenses.approve')) items.push({ key: 'expenses', label: 'Expenses', count: inboxCount?.byEntityType?.EXPENSE ?? expenses.length });
    if (can('sales.invoice.approve')) items.push({ key: 'salesInvoices', label: 'Sales Invoices', count: inboxCount?.byEntityType?.SALES_INVOICE ?? salesInvoiceItems.length });
    items.push({ key: 'history', label: 'Decision History', count: history.length });
    return items;
  }, [can, canAny, inboxCount, purchaseItems.length, returnItems.length, adjustmentItems.length, importReviewFiles.length, receipts.length, payments.length, expenses.length, salesInvoiceItems.length, history.length]);

  const activeTab = tabItems.some((t) => t.key === tab) ? tab : tabItems[0]?.key;

  const handleApproveItem = async (item) => {
    setBusy(true);
    try {
      if (item.entityType === 'PURCHASE') {
        await dispatch(approvePurchaseThunk({ id: item.entityId, expectedLevelNo: item.currentLevelNo })).unwrap();
      } else if (item.entityType === 'PURCHASE_RETURN') {
        await dispatch(approvePurchaseReturnThunk({ id: item.entityId, expectedLevelNo: item.currentLevelNo })).unwrap();
      } else if (item.entityType === 'STOCK_ADJUSTMENT') {
        await dispatch(approveAdjustmentThunk({ id: item.entityId, expectedLevelNo: item.currentLevelNo })).unwrap();
      } else if (item.entityType === 'SALES_INVOICE') {
        await dispatch(approveSalesInvoiceThunk({ id: item.entityId, expectedLevelNo: item.currentLevelNo })).unwrap();
      }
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
      if (item.entityType === 'PURCHASE') {
        if (mode === 'reject') {
          await dispatch(rejectPurchaseThunk({ id: item.entityId, comment, expectedLevelNo: item.currentLevelNo })).unwrap();
        } else {
          await dispatch(returnPurchaseForChangesThunk({ id: item.entityId, comment, expectedLevelNo: item.currentLevelNo })).unwrap();
        }
      } else if (item.entityType === 'PURCHASE_RETURN') {
        if (mode === 'reject') {
          await dispatch(rejectPurchaseReturnThunk({ id: item.entityId, comment, expectedLevelNo: item.currentLevelNo })).unwrap();
        } else {
          await dispatch(returnPurchaseReturnForChangesThunk({ id: item.entityId, comment, expectedLevelNo: item.currentLevelNo })).unwrap();
        }
      } else if (item.entityType === 'STOCK_ADJUSTMENT') {
        if (mode === 'reject') {
          await dispatch(rejectAdjustmentThunk({ id: item.entityId, comment, expectedLevelNo: item.currentLevelNo })).unwrap();
        } else {
          await dispatch(returnAdjustmentThunk({ id: item.entityId, comment, expectedLevelNo: item.currentLevelNo })).unwrap();
        }
      } else if (item.entityType === 'SALES_INVOICE') {
        if (mode === 'reject') {
          await dispatch(rejectSalesInvoiceThunk({ id: item.entityId, comment, expectedLevelNo: item.currentLevelNo })).unwrap();
        } else {
          await dispatch(returnSalesInvoiceThunk({ id: item.entityId, comment, expectedLevelNo: item.currentLevelNo })).unwrap();
        }
      } else if (item.entityType === 'RECEIPT') {
        await dispatch(rejectReceiptThunk({ id: item.entityId, comment })).unwrap();
      } else if (item.entityType === 'PAYMENT') {
        await dispatch(rejectPaymentThunk({ id: item.entityId, comment })).unwrap();
      } else if (item.entityType === 'EXPENSE') {
        await dispatch(rejectExpenseThunk({ id: item.entityId, comment })).unwrap();
      }
      setCommentDialog(null);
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

      {pendingSummary?.mine && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-3.5 py-2 text-xs">
          <span><strong>Actionable:</strong> {pendingSummary.mine.totalCount} item(s)</span>
          <span><strong>Value:</strong> {formatINR(toPaise(pendingSummary.mine.totalAmount || 0))}</span>
          <span><strong>Oldest Waiting:</strong> {pendingSummary.mine.oldestWaitingHours || 0}h</span>
          {pendingSummary.company && (
            <span className="ml-auto text-muted">
              Company total pending: <strong>{pendingSummary.company.totalCount}</strong> ({formatINR(toPaise(pendingSummary.company.totalAmount || 0))})
            </span>
          )}
        </div>
      )}

      <Tabs tabs={tabItems} activeTab={activeTab} onChange={setTab} className="mb-4" />

      {activeTab === 'purchases' && (
        <DataTable
          data={purchaseItems}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'documentNumber', label: 'Voucher #', render: (r) => <span className="font-bold">{r.documentNumber || r.entity?.voucherNumber}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.entity?.purchaseDate || r.submittedAt) }),
            inboxCol({ key: 'party', label: 'Vendor', render: (r) => renderTruncated(r.entity?.vendor?.name || r.partyName || '—', 'max-w-[140px] xl:max-w-[220px]') }),
            inboxCol({ key: 'level', label: 'Level', render: (r) => `L${r.currentLevelNo || 1} / ${r.totalLevels || 1}` }),
            inboxCol({ key: 'amount', label: 'Final Amount', align: 'right', cellClassName: 'font-medium tabular-nums-slashed', render: (r) => formatINR(toPaise(r.amount || r.entity?.netPayable)) }),
            inboxCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status || 'PENDING_APPROVAL'} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center justify-end gap-1">
                  <Button size="xs" variant="ghost" className={ACTION_BTN_CLASS} icon={LuEye} onClick={() => navigate(`/purchases/${r.entityId}`)}>View</Button>
                  <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} disabled={busy} onClick={() => handleApproveItem(r)}>Approve</Button>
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
            inboxCol({ key: 'documentNumber', label: 'Return #', render: (r) => <span className="font-bold">{r.documentNumber || r.entity?.voucherNumber}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.entity?.returnDate || r.submittedAt) }),
            inboxCol({ key: 'party', label: 'Vendor', render: (r) => renderTruncated(r.entity?.purchase?.vendor?.name || r.partyName || '—', 'max-w-[140px] xl:max-w-[220px]') }),
            inboxCol({ key: 'amount', label: 'Return Amount', align: 'right', cellClassName: 'font-medium tabular-nums-slashed', render: (r) => formatINR(toPaise(r.amount || r.entity?.netAmount)) }),
            inboxCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status || 'PENDING_APPROVAL'} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center justify-end gap-1">
                  <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} disabled={busy} onClick={() => handleApproveItem(r)}>Approve</Button>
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
            inboxCol({ key: 'documentNumber', label: 'Adj #', render: (r) => <span className="font-bold">{r.documentNumber || r.entity?.voucherNumber}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.entity?.documentDate || r.submittedAt) }),
            inboxCol({ key: 'warehouse', label: 'Godown', render: (r) => r.entity?.warehouseName || '—' }),
            inboxCol({ key: 'direction', label: 'Dir', render: (r) => r.entity?.direction || '—' }),
            inboxCol({ key: 'weight', label: 'Weight (KG)', align: 'right', cellClassName: 'font-medium tabular-nums-slashed', render: (r) => `${r.entity?.totalWeightKg || r.amount || '0'} KG` }),
            inboxCol({ key: 'level', label: 'Level', render: (r) => `L${r.currentLevelNo || 1} / ${r.totalLevels || 1}` }),
            inboxCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status || 'PENDING_APPROVAL'} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center justify-end gap-1">
                  <Button size="xs" variant="ghost" className={ACTION_BTN_CLASS} icon={LuEye} onClick={() => navigate('/inventory/adjustments')}>View</Button>
                  <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} disabled={busy} onClick={() => handleApproveItem(r)}>Approve</Button>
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

      {activeTab === 'salesInvoices' && (
        <DataTable
          data={salesInvoiceItems}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'documentNumber', label: 'Invoice #', render: (r) => <span className="font-bold">{r.documentNumber || r.entity?.invoiceNumber}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.entity?.invoiceDate || r.submittedAt) }),
            inboxCol({ key: 'party', label: 'Customer', render: (r) => renderTruncated(r.entity?.customer?.name || r.partyName || '—', 'max-w-[140px] xl:max-w-[220px]') }),
            inboxCol({ key: 'amount', label: 'Grand Total', align: 'right', cellClassName: 'font-medium tabular-nums-slashed', render: (r) => formatINR(toPaise(r.amount || r.entity?.grandTotal)) }),
            inboxCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status || 'PENDING_APPROVAL'} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center justify-end gap-1">
                  <Button size="xs" variant="ghost" className={ACTION_BTN_CLASS} icon={LuEye} onClick={() => navigate(`/sales/invoices/${r.entityId}`)}>View</Button>
                  <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} disabled={busy} onClick={() => handleApproveItem(r)}>Approve</Button>
                  <Button size="xs" variant="outline" className={ACTION_BTN_CLASS} icon={LuCornerDownLeft} onClick={() => setCommentDialog({ mode: 'return', item: r })}>Return</Button>
                  <Button size="xs" variant="danger" className={ACTION_BTN_CLASS} icon={LuCircleX} onClick={() => setCommentDialog({ mode: 'reject', item: r })}>Reject</Button>
                </div>
              ),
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
            ? `Reject ${commentDialog?.item?.documentNumber || 'Voucher'}`
            : `Return ${commentDialog?.item?.documentNumber || 'Voucher'} for Changes`
        }
        message="Please provide a clear reason/comment (at least 3 characters)."
        confirmLabel={commentDialog?.mode === 'reject' ? 'Reject' : 'Send Back'}
        confirmVariant={commentDialog?.mode === 'reject' ? 'danger' : 'primary'}
        requireReason
      />
    </div>
  );
}
