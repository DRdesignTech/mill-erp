import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuPower, LuPowerOff, LuRefreshCw } from 'react-icons/lu';
import {
  productsSelectors,
  fetchProductsThunk,
  fetchProductCategoriesThunk,
  createProductCategoryThunk,
  saveProductThunk,
  toggleProductActiveThunk,
} from '@/store/slices/mastersSlice';
import { usePermission } from '@/hooks/usePermission';
import Badge from '@/components/ui/Badge';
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
  const { can } = usePermission();
  const products = useSelector(productsSelectors.selectAll);
  const categories = useSelector((state) => state.masters.categories) || [];
  const categoryItems = useSelector((state) => state.masters.categoryItems) || [];
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, resetFilters } = useTableFilters({ category: 'ALL', status: 'ALL', pageSize: 8 });

  useEffect(() => {
    dispatch(fetchProductCategoriesThunk());
    dispatch(fetchProductsThunk());
  }, [dispatch]);

  const [modalOpen, setModalOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [form, setForm] = useState({ sku: '', name: '', category: categories[0], hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, rateRupees: '4500', minStockKg: 2000 });
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = filters.q.toLowerCase();
    return products.filter((p) => {
      if (filters.category !== 'ALL' && p.category !== filters.category) return false;
      if (filters.status !== 'ALL' && p.status !== filters.status) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.sku || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, filters]);

  const openModal = (p = null) => {
    if (p) {
      setForm({ ...p, rateRupees: ((p.defaultRatePerQuintalPaise || 0) / 100).toFixed(2) });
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
      const catObj = categoryItems.find((c) => c.name === form.category || c.id === form.categoryId);
      const saved = await dispatch(
        saveProductThunk({
          ...form,
          categoryId: catObj?.id || form.categoryId,
          defaultRatePerQuintalPaise: toPaise(form.rateRupees),
          minStockKg: Number(form.minStockKg) || 1000,
          gstRate: Number(form.gstRate) || 0,
        })
      ).unwrap();
      dispatch(addActivityLog({ userId: currentUser?.id, userName: currentUser?.name, roleCode: currentUser?.roleCode, module: 'Products', action: 'Saved', details: `Saved variety ${saved.name}` }));
      dispatch(pushToast({ type: 'success', message: `${saved.name} saved.` }));
      setModalOpen(false);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to save product.' }));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (r) => {
    const activate = r.status !== 'Active';
    try {
      await dispatch(toggleProductActiveThunk({ id: r.id, activate })).unwrap();
      dispatch(pushToast({ type: 'success', message: `${r.name} ${activate ? 'activated' : 'deactivated'}.` }));
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Status update failed.' }));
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
    alignCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status || 'Active'} /> }),
    alignCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      noExport: true,
      render: (r) =>
        can('inventory.edit') ? (
          <div className="inline-flex items-center justify-end gap-1">
            <Button size="xs" variant="ghost" className="!px-1.5 !h-6 [&>svg]:h-3.5 [&>svg]:w-3.5" icon={LuPencil} onClick={() => openModal(r)}>
              Edit
            </Button>
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={r.status === 'Inactive' ? LuPower : LuPowerOff}
              title={r.status === 'Inactive' ? 'Activate' : 'Deactivate'}
              onClick={() => handleToggleStatus(r)}
            />
          </div>
        ) : null,
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Product Categories & Varieties"
        subtitle={`${products.length} varieties across ${categories.length} editable categories`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={LuRefreshCw}
              onClick={() => {
                dispatch(fetchProductCategoriesThunk());
                dispatch(fetchProductsThunk());
              }}
            >
              Refresh
            </Button>
            <Button size="sm" icon={LuPlus} onClick={() => openModal(null)}>Add Variety</Button>
          </div>
        }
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
            onClick={async () => {
              const name = catName.trim();
              if (!name) return;
              const code = name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase() || 'CAT';
              try {
                await dispatch(createProductCategoryThunk({ name, code })).unwrap();
                setCatName('');
                dispatch(pushToast({ type: 'success', message: 'Category added.' }));
              } catch (err) {
                dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to add category.' }));
              }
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
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Status' },
            { value: 'Active', label: 'Active' },
            { value: 'Inactive', label: 'Inactive' },
          ]}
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
