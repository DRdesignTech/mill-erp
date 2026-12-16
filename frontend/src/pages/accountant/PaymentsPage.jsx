import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuCircleCheck, LuBan, LuPrinter, LuRefreshCw } from 'react-icons/lu';
import { vendorsSelectors, customersSelectors } from '@/store/slices/mastersSlice';
import { savePaymentThunk } from '@/store/slices/salesFinanceSlice';
import { approvePaymentThunk, cancelPaymentThunk } from '@/store/thunks/salesFinanceThunks';
import { TODAY_ISO } from '@/utils/constants';
import { isNotFutureDate } from '@/utils/validators';
import { formatINR, formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import { addActivityLog, pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import MoneyInput from '@/components/shared/MoneyInput';
import PaymentDetailsForm from '@/components/shared/PaymentDetailsForm';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import PrintLayout from '@/components/shared/PrintLayout';

export default function PaymentsPage() {
  const dispatch = useDispatch();
  const { can } = usePermission();
  const payments = useSelector((state) => state.salesFinance.payments);
  const purchases = useSelector((state) => state.purchases.purchases.filter((p) => p.status === 'Approved'));
  const vendors = useSelector(vendorsSelectors.selectAll);
  const customers = useSelector(customersSelectors.selectAll);
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const customersMap = useSelector(customersSelectors.selectEntities);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ type: 'ALL', status: 'ALL', pageSize: 12 });

  const [open, setOpen] = useState(false);
  const [printVoucher, setPrintVoucher] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [form, setForm] = useState({
    paymentType: 'Vendor Payment',
    date: TODAY_ISO,
    partyId: vendors[0]?.id || '',
    purchaseId: '',
    amountPaise: 2500000,
    payment: { mode: 'NEFT', bankAccountId: 'acc-bank-hdfc', transactionId: '', rrn: '', utr: '', remarks: '' },
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return payments
      .map((p) => ({
        ...p,
        partyName: p.partyType === 'customer' ? customersMap[p.partyId]?.name : vendorsMap[p.partyId]?.name || p.partyId,
      }))
      .filter((p) => {
        if (filters.type !== 'ALL' && p.paymentType !== filters.type) return false;
        if (filters.status !== 'ALL' && p.status !== filters.status) return false;
        if (q && !p.voucherNumber.toLowerCase().includes(q) && !(p.partyName || '').toLowerCase().includes(q)) return false;
        return true;
      });
  }, [payments, vendorsMap, customersMap, filters]);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!isNotFutureDate(form.date)) return setError('Payment date cannot be in the future.');
    if (!(form.amountPaise > 0)) return setError('Amount must be greater than 0.');
    setSaving(true);
    try {
      const partyType = form.paymentType === 'Customer Refund' ? 'customer' : 'vendor';
      const saved = await dispatch(
        savePaymentThunk({
          date: form.date,
          paymentType: form.paymentType,
          partyType,
          partyId: form.partyId,
          purchaseId: form.paymentType === 'Vendor Payment' && form.purchaseId ? form.purchaseId : null,
          amountPaise: form.amountPaise,
          mode: form.payment.mode,
          bankAccountId: form.payment.bankAccountId,
          transactionId: form.payment.transactionId || '',
          rrn: String(form.payment.rrn || '').trim(),
          utr: String(form.payment.utr || '').trim(),
          remarks: form.payment.remarks || '',
          status: can('payments.approve') ? 'Approved' : 'Pending Approval',
          reconciled: false,
          createdBy: currentUser?.id,
          createdAt: new Date().toISOString(),
          approvedBy: can('payments.approve') ? currentUser?.id : null,
        })
      ).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Payment', action: 'Created', details: `${saved.voucherNumber} (${formatINR(form.amountPaise)})` }));
      dispatch(pushToast({ type: 'success', message: `${saved.voucherNumber} saved.` }));
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const payCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    payCol({ key: 'voucherNumber', label: 'Payment #', sortable: true, render: (r) => <span className="font-bold tabular-nums-slashed">{r.voucherNumber}</span> }),
    payCol({ key: 'date', label: 'Date', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    payCol({ key: 'paymentType', label: 'Type', render: (r) => renderTruncated(r.paymentType, 'max-w-[80px] xl:max-w-[130px]') }),
    payCol({ key: 'partyName', label: 'Vendor / Payee', sortable: true, render: (r) => renderTruncated(r.partyName, 'max-w-[74px] xl:max-w-[155px] 2xl:max-w-[210px]') }),
    payCol({ key: 'mode', label: 'Mode' }),
    payCol({
      key: 'utr',
      label: 'RRN / UTR',
      cellClassName: 'tabular-nums-slashed',
      exportValue: (r) => r.utr || r.rrn || '—',
      render: (r) => renderTruncated(r.utr || r.rrn || '—', 'max-w-[75px] xl:max-w-[125px]'),
    }),
    payCol({
      key: 'amountPaise',
      label: 'Amount',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className="font-bold">{formatINR(r.amountPaise)}</span>,
      footer: (list) => formatINR(list.reduce((s, r) => s + r.amountPaise, 0)),
    }),
    payCol({
      key: 'status',
      label: 'Status',
      headerClassName: '!pl-3.5',
      cellClassName: '!pl-3.5',
      render: (r) => <Badge status={r.status} className={COMPACT_BADGE} />,
    }),
    payCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      noExport: true,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuPrinter}
            onClick={() => setPrintVoucher(r)}
            aria-label="Print"
            title="Print"
          />
          {can('payments.approve') && r.status === 'Pending Approval' && (
            <Button
              size="xs"
              variant="outline"
              className="!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuCircleCheck}
              onClick={() => dispatch(approvePaymentThunk(r.id))}
            >
              Approve
            </Button>
          )}
          {can('payments.cancel') && r.status === 'Approved' && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuBan}
              onClick={() => setCancelTarget(r)}
              aria-label="Cancel"
              title="Cancel"
            />
          )}
        </div>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Vendor Payments, Advances & Customer Refunds"
        subtitle="Manage outgoing vendor settlements, mandi advances, and excess-credit customer refunds"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={LuRefreshCw}
              onClick={() => {
                resetFilters();
                dispatch(pushToast({ type: 'info', message: 'Payments list refreshed.' }));
              }}
            >
              Refresh
            </Button>
            {can('payments.create') && <Button size="sm" icon={LuPlus} onClick={() => setOpen(true)}>New Payment Voucher</Button>}
          </div>
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search voucher # or party..." onReset={resetFilters}>
        <Select
          value={filters.type}
          onChange={(e) => setFilter('type', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Payment Types' },
            { value: 'Vendor Payment', label: 'Vendor Payment' },
            { value: 'Vendor Advance', label: 'Vendor Advance' },
            { value: 'Customer Refund', label: 'Customer Refund' },
          ]}
        />
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Status' },
            { value: 'Approved', label: 'Approved' },
            { value: 'Pending Approval', label: 'Pending Approval' },
            { value: 'Cancelled', label: 'Cancelled' },
          ]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={rows}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="payments"
        scrollClassName="overflow-x-auto"
        showTotals
        exportFileName="mill-erp-payments"
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Record Outgoing Payment / Refund" size="lg">
        <form onSubmit={handleSave} className="space-y-3">
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Voucher Type"
              options={['Vendor Payment', 'Vendor Advance', 'Customer Refund']}
              value={form.paymentType}
              onChange={(e) =>
                setForm({
                  ...form,
                  paymentType: e.target.value,
                  partyId: e.target.value === 'Customer Refund' ? customers[0]?.id : vendors[0]?.id,
                })
              }
            />
            <Select
              label={form.paymentType === 'Customer Refund' ? 'Customer' : 'Vendor'}
              options={(form.paymentType === 'Customer Refund' ? customers : vendors).map((p) => ({ value: p.id, label: p.name }))}
              value={form.partyId}
              onChange={(e) => setForm({ ...form, partyId: e.target.value })}
            />
            <Input label="Payment Date" required type="date" max={TODAY_ISO} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </div>
          {form.paymentType === 'Vendor Payment' && (
            <Select
              label="Purchase Reference (Optional)"
              placeholder="On Account / Multiple Bills"
              value={form.purchaseId}
              onChange={(e) => setForm({ ...form, purchaseId: e.target.value })}
              options={purchases.filter((p) => p.vendorId === form.partyId).map((p) => ({ value: p.id, label: `${p.voucherNumber} (${formatINR(p.finalAmountPaise)})` }))}
            />
          )}
          <div className="max-w-xs">
            <MoneyInput label="Payment Amount" required valuePaise={form.amountPaise} onChangePaise={(p) => setForm({ ...form, amountPaise: p })} />
          </div>
          <PaymentDetailsForm value={form.payment} onChange={(v) => setForm({ ...form, payment: v })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Payment</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(printVoucher)} onClose={() => setPrintVoucher(null)} title="Payment Voucher Print View" size="lg">
        {printVoucher && (
          <PrintLayout documentTitle={printVoucher.paymentType} voucherNumber={printVoucher.voucherNumber}>
            <div className="text-xs space-y-2">
              <p><strong>Paid To:</strong> {printVoucher.partyType === 'customer' ? customersMap[printVoucher.partyId]?.name : vendorsMap[printVoucher.partyId]?.name}</p>
              <p><strong>Date:</strong> {formatDate(printVoucher.date)}</p>
              <p><strong>Mode:</strong> {printVoucher.mode} {printVoucher.utr ? `(UTR: ${printVoucher.utr})` : ''}</p>
              <p className="text-base font-bold pt-2 tabular-nums-slashed">Amount Paid: {formatINR(printVoucher.amountPaise)}</p>
              <p className="text-muted">Remarks: {printVoucher.remarks}</p>
            </div>
          </PrintLayout>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={async (reason) => {
          await dispatch(cancelPaymentThunk({ id: cancelTarget.id, reason })).unwrap();
          setCancelTarget(null);
        }}
        title={`Cancel ${cancelTarget?.voucherNumber || ''}`}
        message="Cancel this payment voucher and reverse ledger entries?"
        confirmLabel="Cancel Payment"
        confirmVariant="danger"
        requireReason
      />
    </div>
  );
}
