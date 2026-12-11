import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useLocation, useNavigate } from 'react-router';
import { LuPlus } from 'react-icons/lu';
import { customersSelectors, vendorsSelectors, productsSelectors } from '@/store/slices/mastersSlice';
import { saveSalesNoteThunk } from '@/store/slices/salesFinanceSlice';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import { addActivityLog, pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Tabs from '@/components/ui/Tabs';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

export default function SalesNotesPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const initialTab = location.pathname.includes('notes') ? 'notes' : 'returns';
  const [tab, setTab] = useState(initialTab);

  const notes = useSelector((state) => state.salesFinance.salesNotes);
  const invoices = useSelector((state) => state.salesFinance.invoices.filter((i) => i.status !== 'Draft' && i.status !== 'Cancelled'));
  const customers = useSelector(customersSelectors.selectAll);
  const vendors = useSelector(vendorsSelectors.selectAll);
  const products = useSelector(productsSelectors.selectAll);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter } = useTableFilters({ pageSize: 8 });

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    noteType: tab === 'returns' ? 'Sales Return' : 'Credit Note',
    partyType: 'customer',
    partyId: customers[0]?.id || '',
    invoiceId: invoices[0]?.id || '',
    productId: products[4]?.id || products[0]?.id || '',
    quantity: '2',
    amountRupees: '9500',
    reason: '',
  });
  const [saving, setSaving] = useState(false);

  const visibleRows = useMemo(() => {
    if (tab === 'returns') return notes.filter((n) => n.noteType === 'Sales Return');
    return notes.filter((n) => n.noteType === 'Credit Note' || n.noteType === 'Debit Note');
  }, [notes, tab]);

  const partyName = (r) => {
    if (r.partyType === 'vendor') return vendors.find((v) => v.id === r.partyId)?.name || r.partyId;
    return customers.find((c) => c.id === r.partyId)?.name || r.partyId;
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.reason.trim()) return;
    setSaving(true);
    try {
      const saved = await dispatch(
        saveSalesNoteThunk({
          noteType: form.noteType,
          partyType: form.partyType,
          partyId: form.partyId,
          invoiceId: form.noteType === 'Sales Return' ? form.invoiceId : null,
          date: TODAY_ISO,
          productId: form.noteType === 'Sales Return' ? form.productId : null,
          warehouseId: 'wh-2',
          quantity: Number(form.quantity) || 0,
          unit: 'Quintal',
          qtyKg: (Number(form.quantity) || 0) * 100,
          amountPaise: toPaise(form.amountRupees),
          reason: form.reason.trim(),
          status: 'Approved',
          createdBy: currentUser?.id,
          approvedBy: currentUser?.id,
        })
      ).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: form.noteType, action: 'Created', details: `Created ${saved.noteNumber}` }));
      dispatch(pushToast({ type: 'success', message: `${saved.noteNumber} posted to ledger.` }));
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    alignCol({ key: 'noteNumber', label: 'Note #', cellClassName: 'tabular-nums-slashed', render: (r) => <span className="font-bold">{r.noteNumber}</span> }),
    alignCol({ key: 'noteType', label: 'Type' }),
    alignCol({ key: 'date', label: 'Date', cellClassName: 'tabular-nums-slashed', render: (r) => formatDate(r.date) }),
    alignCol({ key: 'partyId', label: 'Party', render: (r) => renderTruncated(partyName(r), 'max-w-[110px] xl:max-w-[180px]') }),
    alignCol({ key: 'amountPaise', label: 'Amount', align: 'right', cellClassName: 'tabular-nums-slashed font-medium', render: (r) => formatINR(r.amountPaise) }),
    alignCol({ key: 'reason', label: 'Reason', render: (r) => renderTruncated(r.reason, 'max-w-[140px] xl:max-w-[260px]') }),
    alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
  ];

  return (
    <div>
      <PageHeader
        title="Sales Returns, Credit & Debit Notes"
        subtitle="Manage customer goods returns, rebates (Credit Notes), and extra charges/adjustments (Debit Notes)"
        actions={
          <Button
            size="sm"
            icon={LuPlus}
            onClick={() => {
              setForm({ ...form, noteType: tab === 'returns' ? 'Sales Return' : 'Credit Note', reason: '' });
              setOpen(true);
            }}
          >
            New {tab === 'returns' ? 'Sales Return' : 'Credit / Debit Note'}
          </Button>
        }
      />

      <Tabs
        activeTab={tab}
        onChange={(next) => {
          setTab(next);
          setFilter('page', 1);
          navigate(next === 'returns' ? '/sales/returns' : '/sales/notes', { replace: true });
        }}
        className="mb-4"
        tabs={[
          { key: 'returns', label: 'Sales Returns' },
          { key: 'notes', label: 'Credit & Debit Notes' },
        ]}
      />

      <DataTable
        columns={columns}
        data={visibleRows}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20]}
        alwaysShowPagination
        itemLabel="notes"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-sales-notes"
      />

      <Modal open={open} onClose={() => setOpen(false)} title="New Return / Credit / Debit Note" size="md">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Select label="Note Type" options={['Sales Return', 'Credit Note', 'Debit Note']} value={form.noteType} onChange={(e) => setForm({ ...form, noteType: e.target.value })} />
            <Select
              label="Party Type"
              options={[{ value: 'customer', label: 'Customer' }, { value: 'vendor', label: 'Vendor' }]}
              value={form.partyType}
              onChange={(e) =>
                setForm({
                  ...form,
                  partyType: e.target.value,
                  partyId: e.target.value === 'vendor' ? vendors[0]?.id : customers[0]?.id,
                })
              }
            />
          </div>
          <Select
            label={form.partyType === 'vendor' ? 'Vendor' : 'Customer'}
            options={(form.partyType === 'vendor' ? vendors : customers).map((p) => ({ value: p.id, label: p.name }))}
            value={form.partyId}
            onChange={(e) => setForm({ ...form, partyId: e.target.value })}
          />
          {form.noteType === 'Sales Return' && (
            <div className="grid grid-cols-2 gap-3">
              <Select label="Returned Variety" options={products.map((p) => ({ value: p.id, label: p.name }))} value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} />
              <Input label="Qty (Quintals)" type="number" step="0.1" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            </div>
          )}
          <Input label="Amount (₹)" required type="number" step="0.01" value={form.amountRupees} onChange={(e) => setForm({ ...form, amountRupees: e.target.value })} />
          <Input label="Reason" required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Post Note</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
