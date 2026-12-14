import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuCircleCheck, LuCircleX, LuEye } from 'react-icons/lu';
import { vendorsSelectors, customersSelectors } from '@/store/slices/mastersSlice';
import { approvePurchaseThunk, rejectPurchaseThunk } from '@/store/thunks/purchaseThunks';
import {
  approveReceiptThunk,
  approvePaymentThunk,
  approveExpenseThunk,
} from '@/store/thunks/salesFinanceThunks';
import { formatINR, formatDate } from '@/utils/formatters';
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
  const { can } = usePermission();

  const purchases = useSelector((state) => state.purchases.purchases.filter((p) => p.status === 'Pending Approval'));
  const excelImports = useSelector((state) =>
    state.purchases.excelImports.filter((i) => i.status === 'Ready for Review' || i.status === 'Needs Mapping')
  );
  const receipts = useSelector((state) => state.salesFinance.receipts.filter((r) => r.status === 'Pending Approval'));
  const payments = useSelector((state) => state.salesFinance.payments.filter((p) => p.status === 'Pending Approval'));
  const expenses = useSelector((state) => state.salesFinance.expenses.filter((e) => e.status === 'Pending Approval'));

  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const customersMap = useSelector(customersSelectors.selectEntities);
  const [tab, setTab] = useState(can('purchases.approve') ? 'purchases' : 'receipts');
  const [rejectTarget, setRejectTarget] = useState(null);

  const tabItems = useMemo(() => {
    const items = [];
    if (can('purchases.approve')) items.push({ key: 'purchases', label: 'Purchases', count: purchases.length });
    if (can('imports.approve')) items.push({ key: 'imports', label: 'Excel Batches', count: excelImports.length });
    if (can('receipts.approve')) items.push({ key: 'receipts', label: 'Receipts', count: receipts.length });
    if (can('payments.approve')) items.push({ key: 'payments', label: 'Payments', count: payments.length });
    if (can('expenses.approve')) items.push({ key: 'expenses', label: 'Expenses', count: expenses.length });
    return items;
  }, [can, purchases.length, excelImports.length, receipts.length, payments.length, expenses.length]);

  const activeTab = tabItems.some((t) => t.key === tab) ? tab : tabItems[0]?.key;

  return (
    <div>
      <PageHeader title="Approvals Inbox" subtitle="Pending financial vouchers and uploaded Excel batches requiring authorization" />

      <Tabs tabs={tabItems} activeTab={activeTab} onChange={setTab} className="mb-4" />

      {activeTab === 'purchases' && (
        <DataTable
          data={purchases}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'voucherNumber', label: 'Voucher #', render: (r) => <span className="font-bold">{r.voucherNumber}</span> }),
            inboxCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
            inboxCol({ key: 'vendorId', label: 'Vendor', render: (r) => renderTruncated(vendorsMap[r.vendorId]?.name || r.vendorId, 'max-w-[120px] lg:max-w-[130px] xl:max-w-[220px]') }),
            inboxCol({ key: 'finalAmountPaise', label: 'Final Amount', align: 'right', cellClassName: 'font-medium', render: (r) => formatINR(r.finalAmountPaise) }),
            inboxCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <div className="inline-flex items-center justify-end gap-1">
                  <Button size="xs" variant="ghost" className={ACTION_BTN_CLASS} icon={LuEye} onClick={() => navigate(`/purchases/${r.id}`)}>View</Button>
                  <Button size="xs" className={ACTION_BTN_CLASS} icon={LuCircleCheck} onClick={() => dispatch(approvePurchaseThunk(r.id))}>Approve</Button>
                  <Button size="xs" variant="danger" className={ACTION_BTN_CLASS} icon={LuCircleX} onClick={() => setRejectTarget({ type: 'purchase', id: r.id, label: r.voucherNumber })}>Reject</Button>
                </div>
              ),
            }),
          ]}
        />
      )}

      {activeTab === 'imports' && (
        <DataTable
          data={excelImports}
          scrollClassName={TABLE_SCROLL_CLASS}
          columns={[
            inboxCol({ key: 'fileName', label: 'Excel File', render: (r) => <span title={r.fileName} className="block max-w-[240px] xl:max-w-[360px] truncate font-bold">{r.fileName}</span> }),
            inboxCol({ key: 'rows', label: 'Rows', align: 'right', render: (r) => r.rows?.length || 0 }),
            inboxCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className="!px-1.5 !text-[11px]" /> }),
            inboxCol({
              key: 'actions',
              label: 'Action',
              align: 'right',
              render: (r) => (
                <Button size="xs" className={ACTION_BTN_CLASS} icon={LuEye} onClick={() => navigate(r.status === 'Needs Mapping' ? `/purchase-imports/${r.id}/mapping` : `/purchase-imports/${r.id}/review`)}>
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

      <ConfirmDialog
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        onConfirm={async (reason) => {
          if (rejectTarget?.type === 'purchase') {
            await dispatch(rejectPurchaseThunk({ id: rejectTarget.id, reason })).unwrap();
          }
          setRejectTarget(null);
        }}
        title={`Reject ${rejectTarget?.label || ''}`}
        message="Please provide a rejection reason for the audit log."
        confirmLabel="Reject"
        confirmVariant="danger"
        requireReason
      />
    </div>
  );
}
