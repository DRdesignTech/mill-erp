import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuPencil } from 'react-icons/lu';
import { productsSelectors, saveProductThunk, addCategory } from '@/store/slices/mastersSlice';
import { UNITS, GST_RATES } from '@/utils/constants';
import { formatINR, toPaise } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { addActivityLog, pushToast } from '@/store/actions';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';

export default function ProductCatalogPage() {
  const dispatch = useDispatch();
  const products = useSelector(productsSelectors.selectAll);
  const categories = useSelector((state) => state.masters.categories);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, resetFilters } = useTableFilters({ category: 'ALL', pageSize: 8 });

  const [modalOpen, setModalOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [form, setForm] = useState({ sku: '', name: '', category: categories[0], hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, rateRupees: '4500', minStockKg: 2000 });
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = filters.q.toLowerCase();
    return products.filter((p) => {
      if (filters.category !== 'ALL' && p.category !== filters.category) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, filters]);

  const openModal = (p = null) => {
    if (p) {
      setForm({ ...p, rateRupees: (p.defaultRatePerQuintalPaise / 100).toFixed(2) });
    } else {
      setForm({ sku: `PRD-${products.length + 1}`, name: '', category: categories[0], hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, rateRupees: '4500', minStockKg: 2000 });
    }
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const saved = await dispatch(
        saveProductThunk({
          ...form,
          defaultRatePerQuintalPaise: toPaise(form.rateRupees),
          minStockKg: Number(form.minStockKg) || 1000,
          gstRate: Number(form.gstRate) || 0,
        })
      ).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Products', action: 'Saved', details: `Saved variety ${saved.name}` }));
      dispatch(pushToast({ type: 'success', message: `${saved.name} saved.` }));
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    alignCol({ key: 'sku', label: 'SKU', cellClassName: 'tabular-nums-slashed font-medium' }),
    alignCol({ key: 'name', label: 'Rice / Pulse Variety', render: (r) => <span className="font-bold">{renderTruncated(r.name, 'max-w-[120px] xl:max-w-[210px]')}</span> }),
    alignCol({ key: 'category', label: 'Category', render: (r) => renderTruncated(r.category, 'max-w-[85px] xl:max-w-[135px]') }),
    alignCol({ key: 'hsn', label: 'HSN', cellClassName: 'tabular-nums-slashed' }),
    alignCol({ key: 'gstRate', label: 'GST %', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${r.gstRate}%` }),
    alignCol({ key: 'defaultRatePerQuintalPaise', label: 'Std Rate / Qtl', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => formatINR(r.defaultRatePerQuintalPaise) }),
    alignCol({ key: 'minStockKg', label: 'Min Alert', align: 'right', cellClassName: 'tabular-nums-slashed', render: (r) => `${Number(r.minStockKg).toFixed(0)} KG` }),
    alignCol({
      key: 'actions',
      label: 'Edit',
      align: 'right',
      noExport: true,
      render: (r) => (
        <Button size="xs" variant="ghost" className="!px-1.5 !h-6 [&>svg]:h-3.5 [&>svg]:w-3.5" icon={LuPencil} onClick={() => openModal(r)}>
          Edit
        </Button>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Product Categories & Varieties"
        subtitle={`${products.length} varieties across ${categories.length} editable categories`}
        actions={<Button size="sm" icon={LuPlus} onClick={() => openModal(null)}>Add Variety</Button>}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-3">
        <span className="text-xs font-bold text-main">Categories:</span>
        {categories.map((c) => (
          <span key={c} className="rounded-md border border-border bg-surface-alt px-2 py-0.5 text-xs text-main">{c}</span>
        ))}
        <div className="flex items-center gap-1.5 ml-auto">
          <input
            type="text"
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="New category..."
            className="h-7 rounded border border-border bg-surface px-2 text-xs"
          />
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              if (!catName.trim()) return;
              dispatch(addCategory(catName.trim()));
              setCatName('');
              dispatch(pushToast({ type: 'success', message: 'Category added.' }));
            }}
          >
            Add Category
          </Button>
        </div>
      </div>

      <FilterBar searchValue={filters.q} onSearchChange={(v) => setFilter('q', v)} searchPlaceholder="Search variety or SKU..." onReset={resetFilters}>
        <Select
          value={filters.category}
          onChange={(e) => setFilter('category', e.target.value)}
          options={[{ value: 'ALL', label: 'All Categories' }, ...categories.map((c) => ({ value: c, label: c }))]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={filtered}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="varieties"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-products"
      />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={form.id ? 'Edit Variety' : 'Add Product Variety'} size="md">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="SKU" required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
            <Select label="Category" required options={categories} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
          </div>
          <Input label="Variety Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Input label="HSN Code" value={form.hsn} onChange={(e) => setForm({ ...form, hsn: e.target.value })} />
            <Select label="Default Unit" options={UNITS.map((u) => u.value)} value={form.defaultUnit} onChange={(e) => setForm({ ...form, defaultUnit: e.target.value })} />
            <Select label="GST Rate %" options={GST_RATES.map((g) => ({ value: g, label: `${g}%` }))} value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: Number(e.target.value) })} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Standard Rate (₹ / Quintal)" type="number" step="0.01" value={form.rateRupees} onChange={(e) => setForm({ ...form, rateRupees: e.target.value })} />
            <Input label="Low-Stock Alert Level (KG)" type="number" value={form.minStockKg} onChange={(e) => setForm({ ...form, minStockKg: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Variety</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
