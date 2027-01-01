import { useState, useEffect, useMemo, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import {
  LuPlus,
  LuCircleCheck,
  LuCircleX,
  LuBan,
  LuPrinter,
  LuSend,
  LuRefreshCw,
  LuPaperclip,
  LuUpload,
  LuFolderPlus,
} from 'react-icons/lu';
import {
  fetchExpenseCategoriesThunk,
  createExpenseCategoryThunk,
  fetchExpensesThunk,
  saveExpenseThunk,
  submitExpenseThunk,
  approveExpenseThunk,
  rejectExpenseThunk,
  cancelExpenseThunk,
} from '@/store/thunks/salesFinanceThunks';
import * as salesFinanceService from '@/services/salesFinanceService';
import { TODAY_ISO, GST_RATES } from '@/utils/constants';
import { isNotFutureDate, getTodayIstIso } from '@/utils/validators';
import { formatINR, formatDate } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { usePermission } from '@/hooks/usePermission';
import { useTableFilters } from '@/hooks/useTableFilters';
import { pushToast } from '@/store/actions';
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
import { validatePaymentDetails } from '@/utils/paymentValidation';
import ConfirmDialog from '@/components/shared/ConfirmDialog';
import PrintLayout from '@/components/shared/PrintLayout';
import AttachmentViewer from '@/components/shared/AttachmentViewer';

function todayCalendarIso() {
  return getTodayIstIso() || TODAY_ISO;
}

const createEmptyExpenseForm = (defaultCategoryId = '') => ({
  date: todayCalendarIso(),
  categoryId: defaultCategoryId,
  payeeName: '',
  unitArea: '',
  billRef: '',
  description: '',
  amountPaise: 0,
  gstApplicable: false,
  gstRate: 18,
  isInterState: false,
  submitNow: true,
  payment: { mode: 'Cash', companyBankAccountId: null, bankAccountId: '', transactionId: '', rrn: '', utr: '', remarks: '' },
});

const UI_STATUS_TO_API = {
  Draft: 'DRAFT',
  'Pending Approval': 'PENDING_APPROVAL',
  Approved: 'APPROVED',
  Rejected: 'REJECTED',
  Cancelled: 'CANCELLED',
};

export default function ExpensesPage() {
  const dispatch = useDispatch();
  const { can, canAny } = usePermission();
  const fileInputRef = useRef(null);

  const expenses = useSelector((state) => state.salesFinance.expenses);
  const categories = useSelector((state) => state.salesFinance.expenseCategories);
  const loading = useSelector((state) => state.salesFinance.loading);

  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ category: 'ALL', status: 'ALL', pageSize: 12 });

  const [open, setOpen] = useState(false);
  const [catOpen, setCatOpen] = useState(false);
  const [allCategories, setAllCategories] = useState([]);
  const [editingCatId, setEditingCatId] = useState(null);
  const [catForm, setCatForm] = useState({ name: '', code: '', description: '' });
  const [detailTarget, setDetailTarget] = useState(null);
  const [printVoucher, setPrintVoucher] = useState(null);
  const [actionDialog, setActionDialog] = useState(null);
  const [form, setForm] = useState(() => createEmptyExpenseForm(''));
  const [expenseFiles, setExpenseFiles] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadList = () => {
    const params = { pageSize: 100 };
    if (filters.category !== 'ALL') params.categoryId = filters.category;
    if (filters.status !== 'ALL') params.status = UI_STATUS_TO_API[filters.status] || filters.status;
    if (filters.q) params.q = filters.q;
    dispatch(fetchExpensesThunk(params));
  };

  useEffect(() => {
    dispatch(fetchExpenseCategoriesThunk({ isActive: 'true' }));
    loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.category, filters.status, filters.q]);

  const rows = useMemo(() => {
    const q = filters.q.toLowerCase();
    return expenses.filter((e) => {
      if (filters.category !== 'ALL' && e.categoryId !== filters.category) return false;
      if (filters.status !== 'ALL' && e.status !== filters.status) return false;
      if (
        q &&
        !(e.voucherNumber || '').toLowerCase().includes(q) &&
        !(e.payeeName || '').toLowerCase().includes(q) &&
        !(e.description || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [expenses, filters]);

  const submitSave = async (extra = {}) => {
    setError('');
    if (!form.categoryId) return setError('Select an expense category.');
    if (!form.payeeName.trim()) return setError('Paid To (person, staff, or shop name) is required.');
    if (!isNotFutureDate(form.date)) return setError('Expense date cannot be in the future.');
    if (!(form.amountPaise > 0)) return setError('Amount must be greater than ₹0.');
    const payCheck = validatePaymentDetails(form.payment);
    if (!payCheck.valid) return setError(payCheck.firstError);

    const selectedCat = categories.find((c) => c.id === form.categoryId);
    const metaParts = [];
    if (form.unitArea.trim()) metaParts.push(`Area: ${form.unitArea.trim()}`);
    if (form.billRef.trim()) metaParts.push(`Bill/Ref: ${form.billRef.trim()}`);
    const baseDesc = form.description.trim() || `${selectedCat?.name || 'In-house'} expense — ${form.payeeName.trim()}`;
    const fullDescription = metaParts.length > 0 ? `${baseDesc} (${metaParts.join(' • ')})` : baseDesc;
    const isCash = String(form.payment.mode || '').toUpperCase() === 'CASH';

    setSaving(true);
    try {
      const saved = await dispatch(
        saveExpenseThunk({
          expenseDate: form.date,
          categoryId: form.categoryId,
          payeeName: form.payeeName.trim(),
          description: fullDescription,
          amount: (form.amountPaise / 100).toFixed(2),
          gstApplicable: form.gstApplicable,
          gstRate: form.gstApplicable ? Number(form.gstRate) || 0 : undefined,
          isInterState: form.isInterState,
          paymentMode: salesFinanceService.toApiMode(form.payment.mode),
          companyBankAccountId: isCash
            ? null
            : form.payment.companyBankAccountId || form.payment.bankAccountId || null,
          transactionId: form.payment.transactionId?.trim() || null,
          rrn: form.payment.rrn?.trim() || null,
          utr: form.payment.utr?.trim() || null,
          transactionDate: form.date,
          instrumentNumber: form.payment.instrumentNumber?.trim() || null,
          instrumentDate: form.payment.instrumentDate || null,
          remarks: form.payment.remarks?.trim() || null,
          submit: form.submitNow,
          ...extra,
        })
      ).unwrap();

      if (!isCash && saved?.id && expenseFiles.length > 0) {
        for (const f of expenseFiles) {
          try {
            await salesFinanceService.uploadExpenseAttachment(saved.id, f);
          } catch {
            dispatch(pushToast({ type: 'warning', title: 'Attachment Failed', message: `Could not upload ${f.name}.` }));
          }
        }
      }

      setExpenseFiles([]);
      setOpen(false);
    } catch (err) {
      if (err?.details?.requiresAcknowledgement && !extra.acknowledgeWarnings) {
        const ok = window.confirm(`${err.details.warnings?.join('\n') || err.message}\n\nProceed anyway?`);
        if (ok) return submitSave({ ...extra, acknowledgeWarnings: true });
      } else if (err?.code === 'DUPLICATE_PAYMENT_REFERENCE' && !extra.confirmDuplicate) {
        const ok = window.confirm(`${err.message}\n\nConfirm duplicate payment reference?`);
        if (ok) return submitSave({ ...extra, confirmDuplicate: true });
      } else {
        setError(err?.message || 'Failed to save expense');
      }
    } finally {
      setSaving(false);
    }
  };

  const refreshDetail = async (expId) => {
    const fresh = await salesFinanceService.fetchExpenseById(expId);
    setDetailTarget(fresh);
    loadList();
  };

  const expCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    expCol({ key: 'voucherNumber', label: 'Expense #', sortable: true, render: (r) => <span className="font-bold tabular-nums-slashed">{r.voucherNumber || 'DRAFT'}</span> }),
    expCol({ key: 'date', label: 'Date', sortable: true, cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    expCol({ key: 'category', label: 'Category', sortable: true, render: (r) => renderTruncated(r.category, 'max-w-[95px] xl:max-w-[165px] 2xl:max-w-[210px]') }),
    expCol({ key: 'payeeName', label: 'Payee', sortable: true, render: (r) => renderTruncated(r.payeeName || r.description, 'max-w-[100px] xl:max-w-[180px] 2xl:max-w-[230px]') }),
    expCol({ key: 'mode', label: 'Mode' }),
    expCol({
      key: 'amountPaise',
      label: 'Total Amount',
      align: 'right',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => <span className="font-bold">{formatINR(r.amountPaise)}</span>,
      footer: (list) => formatINR(list.reduce((s, r) => s + (r.amountPaise || 0), 0)),
    }),
    expCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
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
            icon={LuPaperclip}
            onClick={() => refreshDetail(r.id)}
            title="Bills & Attachments"
          />
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuPrinter}
            onClick={() => setPrintVoucher(r)}
            aria-label="Print expense voucher"
            title="Print"
          />
          {can('expenses.create') && (r.rawStatus === 'DRAFT' || r.rawStatus === 'REJECTED') && (
            <Button
              size="xs"
              variant="outline"
              className="!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3 [&>svg]:w-3"
              icon={LuSend}
              onClick={() => dispatch(submitExpenseThunk({ id: r.id }))}
            >
              Submit
            </Button>
          )}
          {can('expenses.approve') && r.rawStatus === 'PENDING_APPROVAL' && (
            <>
              <Button
                size="xs"
                variant="outline"
                className="!px-1.5 !h-6 !text-[11px] !gap-1 [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={LuCircleCheck}
                onClick={() => dispatch(approveExpenseThunk(r.id))}
              >
                Approve
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 text-danger [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={LuCircleX}
                onClick={() => setActionDialog({ mode: 'reject', row: r })}
                title="Reject"
              />
            </>
          )}
          {can('expenses.cancel') && r.rawStatus !== 'CANCELLED' && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuBan}
              onClick={() => setActionDialog({ mode: 'cancel', row: r })}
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
        title="Mill & Operational Expenses"
        subtitle="Track electricity, labour, loading, machinery maintenance, packaging, and warehouse expenses with GST"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" icon={LuRefreshCw} loading={loading} onClick={loadList}>
              Refresh
            </Button>
            {canAny(['finance.settings.manage', 'admin.settings']) && (
              <Button
                variant="outline"
                size="sm"
                icon={LuFolderPlus}
                onClick={async () => {
                  setEditingCatId(null);
                  setCatForm({ name: '', code: '', description: '' });
                  setCatOpen(true);
                  try {
                    const list = await salesFinanceService.fetchExpenseCategories({});
                    setAllCategories(list);
                  } catch {
                    setAllCategories(categories);
                  }
                }}
              >
                Manage Categories
              </Button>
            )}
            {can('expenses.create') && (
              <Button
                size="sm"
                icon={LuPlus}
                onClick={() => {
                  setError('');
                  setExpenseFiles([]);
                  setForm(createEmptyExpenseForm(categories[0]?.id || ''));
                  setOpen(true);
                }}
              >
                New Expense
              </Button>
            )}
          </div>
        }
      />

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search expense #, payee, or description..." onReset={resetFilters}>
        <Select
          value={filters.category}
          onChange={(e) => setFilter('category', e.target.value)}
          options={[{ value: 'ALL', label: 'All Categories' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]}
        />
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Status' },
            { value: 'Draft', label: 'Draft' },
            { value: 'Pending Approval', label: 'Pending Approval' },
            { value: 'Approved', label: 'Approved' },
            { value: 'Rejected', label: 'Rejected' },
            { value: 'Cancelled', label: 'Cancelled' },
          ]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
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

      <Modal open={open} onClose={() => setOpen(false)} title="Record In-House / Mill Expense" size="lg">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitSave();
          }}
          className="space-y-5"
        >
          {error && (
            <div className="rounded-lg border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger">
              {error}
            </div>
          )}

          {/* 1. In-house Expense Details */}
          <div className="space-y-4 rounded-xl border border-border bg-surface-alt/25 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted">1. Expense Details</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
              <Select
                label="Expense Category"
                required
                options={categories.map((c) => ({ value: c.id, label: c.name }))}
                value={form.categoryId}
                onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              />
              <Input
                label="Paid To (Person / Staff)"
                required
                value={form.payeeName}
                onChange={(e) => setForm({ ...form, payeeName: e.target.value })}
                placeholder="e.g. Electrician, Labour Team, Shop"
              />
              <Input
                label="Expense Date"
                required
                type="date"
                max={todayCalendarIso()}
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <Input
                label="Mill Unit / Area (Optional)"
                value={form.unitArea}
                onChange={(e) => setForm({ ...form, unitArea: e.target.value })}
                placeholder="e.g. Main Mill, Boiler, Godown 2, Office"
              />
              <Input
                label="Bill / Slip / Meter # (Optional)"
                value={form.billRef}
                onChange={(e) => setForm({ ...form, billRef: e.target.value })}
                placeholder="e.g. EB-Dec-2026, Slip #42"
              />
            </div>
            <Input
              label="What was this expense for?"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="e.g. Monthly electricity bill, daily labour, diesel, machine belt repair, tea & snacks"
            />
          </div>

          {/* 2. Amount & GST */}
          <div className="space-y-4 rounded-xl border border-border bg-surface-alt/25 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted">2. Amount &amp; Tax</p>
            <div className={`grid grid-cols-1 ${form.gstApplicable ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-4 items-end`}>
              <MoneyInput
                label={form.gstApplicable ? 'Base Amount (Excl. GST)' : 'Amount (₹)'}
                required
                valuePaise={form.amountPaise}
                onChangePaise={(p) => setForm({ ...form, amountPaise: p })}
              />
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-surface px-3 py-2.5 min-h-[42px]">
                <label className="flex items-center gap-2 text-xs font-medium text-main cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.gstApplicable}
                    onChange={(e) => setForm({ ...form, gstApplicable: e.target.checked })}
                  />
                  GST Applicable
                </label>
                {form.gstApplicable && (
                  <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.isInterState}
                      onChange={(e) => setForm({ ...form, isInterState: e.target.checked })}
                    />
                    Inter-State (IGST)
                  </label>
                )}
              </div>
              {form.gstApplicable && (
                <Select
                  label="GST Rate (%)"
                  options={GST_RATES.filter((r) => r > 0).map((r) => ({ value: String(r), label: `${r}%` }))}
                  value={String(form.gstRate)}
                  onChange={(e) => setForm({ ...form, gstRate: Number(e.target.value) })}
                />
              )}
            </div>
            {form.gstApplicable && form.amountPaise > 0 && (() => {
              const gstPaise = Math.round((form.amountPaise * (Number(form.gstRate) || 0)) / 100);
              const totalPaise = form.amountPaise + gstPaise;
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3.5 py-2.5 text-xs">
                  <span className="text-muted">
                    Base: <strong className="text-main">{formatINR(form.amountPaise)}</strong>
                    {' • '}
                    {form.isInterState ? `IGST (${form.gstRate}%)` : `CGST + SGST (${form.gstRate}%)`}:{' '}
                    <strong className="text-main">{formatINR(gstPaise)}</strong>
                  </span>
                  <span className="font-bold text-main">
                    Total Payable: {formatINR(totalPaise)}
                  </span>
                </div>
              );
            })()}
          </div>

          {/* 3. Payment Mode & Reference */}
          <div className="space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted px-1">3. Payment Mode &amp; Reference</p>
            <PaymentDetailsForm
              value={form.payment}
              onChange={(v) => {
                if (String(v?.mode || '').toUpperCase() === 'CASH') setExpenseFiles([]);
                setForm({ ...form, payment: v });
              }}
            />
          </div>

          {/* 4. Bill / Receipt Attachment (hidden for Cash) */}
          {String(form.payment.mode || '').toUpperCase() !== 'CASH' && (
            <div className="space-y-2 rounded-xl border border-dashed border-border bg-surface-alt/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-main">4. Bill / Receipt Proof (PDF / Image)</p>
                  <p className="text-[11px] text-muted mt-0.5">Optional — attach bill, payment screenshot, or voucher (JPG, PNG, PDF)</p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-main hover:border-accent hover:text-accent transition-colors">
                  <span>Choose File(s)</span>
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || []);
                      if (picked.length > 0) setExpenseFiles((prev) => [...prev, ...picked]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {expenseFiles.length > 0 && (
                <div className="mt-2 space-y-1.5">
                  {expenseFiles.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs">
                      <span className="truncate font-medium text-main">{f.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10.5px] text-muted">{(f.size / 1024).toFixed(1)} KB</span>
                        <button
                          type="button"
                          onClick={() => setExpenseFiles((prev) => prev.filter((_, i) => i !== idx))}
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

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
              <input
                type="checkbox"
                checked={form.submitNow}
                onChange={(e) => setForm({ ...form, submitNow: e.target.checked })}
              />
              Submit for approval immediately upon saving
            </label>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" loading={saving}>Save Expense</Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Expense Categories Manager Modal */}
      <Modal
        open={catOpen}
        onClose={() => {
          setCatOpen(false);
          setEditingCatId(null);
          setCatForm({ name: '', code: '', description: '' });
        }}
        title="Manage Expense Categories"
        size="md"
      >
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!catForm.name.trim()) return;
              if (editingCatId) {
                await salesFinanceService.updateExpenseCategory(editingCatId, {
                  name: catForm.name.trim(),
                  description: catForm.description.trim() || undefined,
                });
                dispatch(pushToast({ type: 'success', title: 'Category Updated', message: catForm.name.trim() }));
              } else {
                await dispatch(createExpenseCategoryThunk(catForm)).unwrap();
              }
              dispatch(fetchExpenseCategoriesThunk({ isActive: 'true' }));
              const refreshed = await salesFinanceService.fetchExpenseCategories({}).catch(() => []);
              setAllCategories(refreshed);
              setEditingCatId(null);
              setCatForm({ name: '', code: '', description: '' });
            }}
            className="space-y-3 border-b border-border pb-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Category Name" required value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} />
              <Input
                label="Code (Optional)"
                disabled={Boolean(editingCatId)}
                value={catForm.code}
                onChange={(e) => setCatForm({ ...catForm, code: e.target.value.toUpperCase() })}
                placeholder="e.g. DIESEL"
              />
            </div>
            <Input label="Description" value={catForm.description} onChange={(e) => setCatForm({ ...catForm, description: e.target.value })} />
            <div className="flex justify-end gap-2">
              {editingCatId && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setEditingCatId(null);
                    setCatForm({ name: '', code: '', description: '' });
                  }}
                >
                  Cancel Edit
                </Button>
              )}
              <Button type="submit" size="xs">{editingCatId ? 'Update Category' : 'Create Category'}</Button>
            </div>
          </form>

          <div className="max-h-60 overflow-y-auto space-y-1.5 text-xs">
            {(allCategories.length ? allCategories : categories).map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 rounded border border-border px-2.5 py-1.5">
                <div>
                  <span className="font-semibold">{c.name}</span>
                  {c.code && <span className="ml-1.5 text-muted">({c.code})</span>}
                  {c.isActive === false && <span className="ml-2 text-danger">[Inactive]</span>}
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      setEditingCatId(c.id);
                      setCatForm({ name: c.name || '', code: c.code || '', description: c.description || '' });
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={async () => {
                      await salesFinanceService.updateExpenseCategory(c.id, { isActive: c.isActive === false });
                      dispatch(fetchExpenseCategoriesThunk({ isActive: 'true' }));
                      const refreshed = await salesFinanceService.fetchExpenseCategories({}).catch(() => []);
                      setAllCategories(refreshed);
                      dispatch(pushToast({ type: 'info', title: c.isActive === false ? 'Category Activated' : 'Category Deactivated', message: c.name }));
                    }}
                  >
                    {c.isActive === false ? 'Activate' : 'Deactivate'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(detailTarget)} onClose={() => setDetailTarget(null)} title={`Expense ${detailTarget?.voucherNumber || ''} — Bills & Proofs`} size="lg">
        {detailTarget && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <div>
                <p><strong>Payee:</strong> {detailTarget.payeeName} • <strong>Category:</strong> {detailTarget.category}</p>
                <p className="text-muted">{detailTarget.description}</p>
              </div>
              {canAny(['expenses.attachments.upload', 'expenses.create']) && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      await salesFinanceService.uploadExpenseAttachment(detailTarget.id, file);
                      await refreshDetail(detailTarget.id);
                      dispatch(pushToast({ type: 'success', title: 'Uploaded', message: file.name }));
                    }}
                  />
                  <Button size="xs" variant="outline" icon={LuUpload} onClick={() => fileInputRef.current?.click()}>
                    Upload Bill
                  </Button>
                </>
              )}
            </div>
            <AttachmentViewer
              attachments={detailTarget.attachments || []}
              emptyText="No bill attachments uploaded yet."
              customGetUrl={(att) => salesFinanceService.getExpenseAttachmentUrl(detailTarget.id, att.id)}
              onDelete={async (att) => {
                await salesFinanceService.deleteExpenseAttachment(detailTarget.id, att.id);
                await refreshDetail(detailTarget.id);
              }}
            />
          </div>
        )}
      </Modal>

      <Modal open={Boolean(printVoucher)} onClose={() => setPrintVoucher(null)} title="Expense Voucher Print View" size="lg">
        {printVoucher && (
          <PrintLayout documentTitle="Operational Expense Voucher" voucherNumber={printVoucher.voucherNumber}>
            <div className="text-xs space-y-2">
              <p><strong>Payee:</strong> {printVoucher.payeeName}</p>
              <p><strong>Category:</strong> {printVoucher.category}</p>
              <p><strong>Date:</strong> {formatDate(printVoucher.date)}</p>
              <p><strong>Description:</strong> {printVoucher.description}</p>
              <p>
                <strong>Mode:</strong> {printVoucher.mode}{' '}
                {printVoucher.utr ? `(UTR: ${printVoucher.utr})` : printVoucher.rrn ? `(RRN: ${printVoucher.rrn})` : ''}
              </p>
              <p className="text-base font-bold pt-2 tabular-nums-slashed">Total Paid: {formatINR(printVoucher.amountPaise)}</p>
              {printVoucher.remarks && <p className="text-muted">Remarks: {printVoucher.remarks}</p>}
            </div>
          </PrintLayout>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(actionDialog)}
        onClose={() => setActionDialog(null)}
        onConfirm={async (reason) => {
          const { mode, row } = actionDialog;
          if (mode === 'reject') await dispatch(rejectExpenseThunk({ id: row.id, comment: reason })).unwrap();
          else await dispatch(cancelExpenseThunk({ id: row.id, reason })).unwrap();
          setActionDialog(null);
        }}
        title={actionDialog?.mode === 'reject' ? `Reject ${actionDialog?.row?.voucherNumber}` : `Cancel ${actionDialog?.row?.voucherNumber}`}
        message="Provide reason (min 3 characters)."
        confirmLabel="Confirm"
        confirmVariant="danger"
        requireReason
      />
    </div>
  );
}