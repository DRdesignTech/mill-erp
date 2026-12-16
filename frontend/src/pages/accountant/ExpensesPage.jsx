import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuCircleCheck, LuPrinter, LuRefreshCw } from 'react-icons/lu';
import { saveExpenseThunk } from '@/store/slices/salesFinanceSlice';
import { approveExpenseThunk } from '@/store/thunks/salesFinanceThunks';
import { EXPENSE_CATEGORIES, TODAY_ISO } from '@/utils/constants';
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
import PrintLayout from '@/components/shared/PrintLayout';

export default function ExpensesPage() {
  const dispatch = useDispatch();
  const { can } = usePermission();
  const expenses = useSelector((state) => state.salesFinance.expenses);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ category: 'ALL', status: 'ALL', pageSize: 12 });

  const [open, setOpen] = useState(false);
  const [printVoucher, setPrintVoucher] = useState(null);
  const [form, setForm] = useState({
    date: TODAY_ISO,
    category: EXPENSE_CATEGORIES[0],
    payeeName: '',
    amountPaise: 500000,
    payment: { mode: 'Cash', bankAccountId: 'acc-cash', transactionId: '', rrn: '', utr: '', remarks: '' },
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return expenses.filter((e) => {
      if (filters.category !== 'ALL' && e.category !== filters.category) return false;
      if (filters.status !== 'ALL' && e.status !== filters.status) return false;
      if (q && !e.voucherNumber.toLowerCase().includes(q) && !e.payeeName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [expenses, filters]);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.payeeName.trim()) return setError('Payee name is required.');
    if (!isNotFutureDate(form.date)) return setError('Date cannot be in the future.');
    if (!(form.amountPaise > 0)) return setError('Amount must be greater than 0.');
    setSaving(true);
    try {
      const saved = await dispatch(
        saveExpenseThunk({
          date: form.date,
          category: form.category,
          payeeName: form.payeeName.trim(),
          amountPaise: form.amountPaise,
          mode: form.payment.mode,
          bankAccountId: form.payment.bankAccountId,
          transactionId: form.payment.transactionId || '',
          rrn: String(form.payment.rrn || '').trim(),
          utr: String(form.payment.utr || '').trim(),
          remarks: form.payment.remarks || `${form.category} voucher`,
          status: can('expenses.approve') ? 'Approved' : 'Pending Approval',
          createdBy: currentUser?.id,
          approvedBy: can('expenses.approve') ? currentUser?.id : null,
        })
      ).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Expense', action: 'Created', details: `${saved.voucherNumber} (${form.category})` }));
      dispatch(pushToast({ type: 'success', message: `${saved.voucherNumber} recorded.` }));
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const expCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    expCol({ key: 'voucherNumber', label: 'Expense #', sortable: true, render: (r) => <span className="font-bold tabular-nums-slashed">{r.voucherNumber}</span> }),
    expCol({ key: 'date', label: 'Date', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    expCol({ key: 'category', label: 'Category', sortable: true, render: (r) => renderTruncated(r.category, 'max-w-[95px] xl:max-w-[165px] 2xl:max-w-[210px]') }),
    expCol({ key: 'payeeName', label: 'Payee', sortable: true, render: (r) => renderTruncated(r.payeeName, 'max-w-[100px] xl:max-w-[180px] 2xl:max-w-[230px]') }),
    expCol({ key: 'mode', label: 'Mode' }),
    expCol({
      key: 'amountPaise',
      label: 'Amount',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className="font-bold">{formatINR(r.amountPaise)}</span>,
      footer: (list) => formatINR(list.reduce((s, r) => s + r.amountPaise, 0)),
    }),
    expCol({
      key: 'status',
      label: 'Status',
      headerClassName: '!pl-4',
      cellClassName: '!pl-4',
      render: (r) => <Badge status={r.status} className={COMPACT_BADGE} />,
    }),
    expCol({
      key: 'actions',
      label: 'Action',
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
            aria-label="Print expense voucher"
            title="Print"
          />
          {can('expenses.approve') && r.status === 'Pending Approval' && (
            <Button
              size="xs"
              variant="outline"
              className="!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuCircleCheck}
              onClick={() => dispatch(approveExpenseThunk(r.id))}
            >
              Approve
            </Button>
          )}
        </div>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Mill & Operational Expenses"
        subtitle="Track electricity, labour, loading, machinery maintenance, packaging, and warehouse expenses"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={LuRefreshCw}
              onClick={() => {
                resetFilters();
                dispatch(pushToast({ type: 'info', message: 'Expenses list refreshed.' }));
              }}
            >
              Refresh
            </Button>
            {can('expenses.create') && <Button size="sm" icon={LuPlus} onClick={() => setOpen(true)}>New Expense</Button>}
          </div>
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search expense # or payee..." onReset={resetFilters}>
        <Select
          value={filters.category}
          onChange={(e) => setFilter('category', e.target.value)}
          options={[{ value: 'ALL', label: 'All Categories' }, ...EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))]}
        />
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[{ value: 'ALL', label: 'All Status' }, { value: 'Approved', label: 'Approved' }, { value: 'Pending Approval', label: 'Pending Approval' }]}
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
        itemLabel="expenses"
        scrollClassName="overflow-x-auto"
        showTotals
        exportFileName="mill-erp-expenses"
      />

      <Modal open={open} onClose={() => setOpen(false)} title="Record Operational Expense" size="lg">
        <form onSubmit={handleSave} className="space-y-3">
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select label="Category" required options={EXPENSE_CATEGORIES} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
            <Input label="Payee / Vendor" required value={form.payeeName} onChange={(e) => setForm({ ...form, payeeName: e.target.value })} />
            <Input label="Expense Date" required type="date" max={TODAY_ISO} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </div>
          <div className="max-w-xs">
            <MoneyInput label="Amount" required valuePaise={form.amountPaise} onChangePaise={(p) => setForm({ ...form, amountPaise: p })} />
          </div>
          <PaymentDetailsForm value={form.payment} onChange={(v) => setForm({ ...form, payment: v })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Expense</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(printVoucher)} onClose={() => setPrintVoucher(null)} title="Expense Voucher Print View" size="lg">
        {printVoucher && (
          <PrintLayout documentTitle="Operational Expense Voucher" voucherNumber={printVoucher.voucherNumber}>
            <div className="text-xs space-y-2">
              <p><strong>Payee:</strong> {printVoucher.payeeName}</p>
              <p><strong>Category:</strong> {printVoucher.category}</p>
              <p><strong>Date:</strong> {formatDate(printVoucher.date)}</p>
              <p>
                <strong>Mode:</strong> {printVoucher.mode}{' '}
                {printVoucher.utr ? `(UTR: ${printVoucher.utr})` : printVoucher.rrn ? `(RRN: ${printVoucher.rrn})` : ''}
              </p>
              <p className="text-base font-bold pt-2 tabular-nums-slashed">Amount Paid: {formatINR(printVoucher.amountPaise)}</p>
              {printVoucher.remarks && <p className="text-muted">Remarks: {printVoucher.remarks}</p>}
            </div>
          </PrintLayout>
        )}
      </Modal>
    </div>
  );
}
