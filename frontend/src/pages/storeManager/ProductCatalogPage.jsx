import { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuPower, LuPowerOff, LuRefreshCw, LuHistory, LuTags, LuChevronDown } from 'react-icons/lu';
import {
  productsSelectors,
  fetchProductsThunk,
  fetchProductCategoriesThunk,
  createProductCategoryThunk,
  updateProductCategoryThunk,
  saveProductThunk,
  toggleProductActiveThunk,
} from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import { fetchProductPurchaseHistoryThunk } from '@/store/thunks/purchaseThunks';
import { usePermission } from '@/hooks/usePermission';
import Badge from '@/components/ui/Badge';
import { UNITS, GST_RATES } from '@/utils/constants';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import { alignCol, renderTruncated } from '@/utils/tableColumns';
import { addActivityLog, pushToast } from '@/store/actions';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import ModalLoader from '@/components/ui/ModalLoader';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';

export default function ProductCatalogPage() {
  const dispatch = useDispatch();
  const { can } = usePermission();
  const products = useSelector(productsSelectors.selectAll);
  const categories = useSelector((state) => state.masters.categories) || [];
  const categoryItems = useSelector((state) => state.masters.categoryItems) || [];
  const productHistory = useSelector((state) => state.purchases.productHistory);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, resetFilters } = useTableFilters({ category: 'ALL', status: 'ALL', pageSize: 8 });

  useEffect(() => {
    dispatch(fetchProductCategoriesThunk());
    dispatch(fetchProductsThunk());
  }, [dispatch]);

  const [modalOpen, setModalOpen] = useState(false);
  const [historyProduct, setHistoryProduct] = useState(null);
  const [catName, setCatName] = useState('');
  const [catSaving, setCatSaving] = useState(false);
  const [catEditSaving, setCatEditSaving] = useState(false);
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
  const categoryDropdownButtonRef = useRef(null);
  const [categoryDropdownPosition, setCategoryDropdownPosition] = useState(null);
  const [selectedCategoryKey, setSelectedCategoryKey] = useState('');
  const [categoryStatusTarget, setCategoryStatusTarget] = useState(null);
  const [categoryStatusSaving, setCategoryStatusSaving] = useState(false);
  const [statusTarget, setStatusTarget] = useState(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [catEditing, setCatEditing] = useState(null);
  const [catEditName, setCatEditName] = useState('');
  const [form, setForm] = useState({ sku: '', name: '', category: categories[0], hsn: '100630', defaultUnit: 'Quintal', gstRate: 5, rateRupees: '4500', minStockKg: 2000 });
  const [saving, setSaving] = useState(false);
  const managedCategories = categoryItems.length
    ? categoryItems
    : categories.map((name) => ({ id: null, name, isActive: true }));
  const selectedCategory =
    managedCategories.find((category) => String(category.id || category.name) === selectedCategoryKey) || managedCategories[0];

  useEffect(() => {
    if (!categoryDropdownOpen) return undefined;
    const positionDropdown = () => {
      const rect = categoryDropdownButtonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const menuHeight = Math.min(208, window.innerHeight - 24);
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const openAbove = spaceBelow < Math.min(menuHeight, 140) && rect.top > spaceBelow;
      setCategoryDropdownPosition({
        left: rect.left,
        width: rect.width,
        top: openAbove ? Math.max(12, rect.top - menuHeight - 4) : rect.bottom + 4,
        maxHeight: Math.max(100, openAbove ? rect.top - 20 : spaceBelow),
      });
    };
    positionDropdown();
    window.addEventListener('resize', positionDropdown);
    window.addEventListener('scroll', positionDropdown, true);
    return () => {
      window.removeEventListener('resize', positionDropdown);
      window.removeEventListener('scroll', positionDropdown, true);
    };
  }, [categoryDropdownOpen]);

  const filtered = useMemo(() => {
    const q = filters.q.toLowerCase();
    return products.filter((p) => {
      if (filters.category !== 'ALL' && p.category !== filters.category) return false;
      if (filters.status !== 'ALL' && p.status !== filters.status) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.sku || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, filters]);

  const openModal = async (p = null) => {
    if (p) {
      let fresh = p;
      if (/^[0-9a-f-]{36}$/i.test(p.id)) {
        try {
          fresh = await masterService.getProduct(p.id);
        } catch {
          fresh = p;
        }
      }
      setForm({ ...fresh, rateRupees: ((fresh.defaultRatePerQuintalPaise || 0) / 100).toFixed(2) });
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

  const handleToggleStatus = (r) => {
    setStatusTarget(r);
  };

  const confirmToggleStatus = async () => {
    if (!statusTarget) return;
    const activate = statusTarget.status !== 'Active';
    setStatusSaving(true);
    try {
      await dispatch(toggleProductActiveThunk({ id: statusTarget.id, activate })).unwrap();
      dispatch(pushToast({ type: 'success', message: `${statusTarget.name} ${activate ? 'activated' : 'deactivated'}.` }));
      setStatusTarget(null);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Status update failed.' }));
    } finally {
      setStatusSaving(false);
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
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1">
          {can('purchases.view') && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={LuHistory}
              title="Purchase History"
              onClick={() => {
                setHistoryProduct(r);
                dispatch(fetchProductPurchaseHistoryThunk({ productId: r.id, params: { pageSize: 30 } }));
              }}
            />
          )}
          {can('inventory.edit') && (
            <>
              <Button size="xs" variant="ghost" className="!px-1.5 !h-6 [&>svg]:h-3.5 [&>svg]:w-3.5" icon={LuPencil} onClick={() => openModal(r)}>
                Edit
              </Button>
              <Button
                size="xs"
                variant="ghost"
                className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
                icon={r.status === 'Inactive' ? undefined : LuPowerOff}
                title={r.status === 'Inactive' ? 'Activate' : 'Deactivate'}
                onClick={() => handleToggleStatus(r)}
              >
                {r.status === 'Inactive' && (
                  <span className="relative flex h-3.5 w-3.5 items-center justify-center">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#388E3C] opacity-60" />
                    <LuPower className="relative h-3.5 w-3.5 text-[#2E7D32]" />
                  </span>
                )}
              </Button>
            </>
          )}
        </div>
      ),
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
            <Button
              variant="outline"
              size="sm"
              icon={LuTags}
              onClick={() => setCategoriesModalOpen(true)}
            >
              Categories
            </Button>
            <Button size="sm" icon={LuPlus} onClick={() => openModal(null)}>Add Variety</Button>
          </div>
        }
      />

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
            <Select
              label="Category"
              required
              options={
                categoryItems.length
                  ? categoryItems.filter((c) => c.isActive !== false).map((c) => c.name)
                  : categories
              }
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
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

      <Modal
        open={Boolean(historyProduct)}
        onClose={() => setHistoryProduct(null)}
        title={`Purchase History — ${historyProduct?.name || ''}`}
        size="xl"
      >
        {historyProduct && productHistory?.summary?.product?.id === historyProduct.id ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-surface-alt p-2.5">
              <div><span className="text-muted block">Total Lots</span><span className="font-bold">{productHistory.summary.lineCount}</span></div>
              <div><span className="text-muted block">Total Qty (KG)</span><span className="font-bold tabular-nums-slashed">{productHistory.summary.totalQuantityKg} KG</span></div>
              <div><span className="text-muted block">Avg Rate / KG</span><span className="font-bold tabular-nums-slashed">₹{productHistory.summary.avgRatePerKg}</span></div>
            </div>
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full text-xs">
                <thead className="bg-surface-alt border-b border-border">
                  <tr>
                    <th className="p-2 text-left">Voucher #</th>
                    <th className="p-2 text-left">Date</th>
                    <th className="p-2 text-left">Vendor</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Weight (KG)</th>
                    <th className="p-2 text-right">Rate</th>
                    <th className="p-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(productHistory.items || []).map((row, idx) => (
                    <tr key={row.lineId || row.id || idx}>
                      <td className="p-2 font-bold">{row.voucherNumber || row.purchase?.voucherNumber || '—'}</td>
                      <td className="p-2 tabular-nums-slashed">{formatDate(row.purchaseDate || row.purchase?.purchaseDate)}</td>
                      <td className="p-2">{row.vendor?.name || row.vendorName || row.purchase?.vendor?.name || '—'}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{row.quantity} {row.unit}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{row.weightKg}</td>
                      <td className="p-2 text-right tabular-nums-slashed">{formatINR(toPaise(row.rate))}</td>
                      <td className="p-2 text-right font-bold tabular-nums-slashed">{formatINR(toPaise(row.amount))}</td>
                    </tr>
                  ))}
                  {(!productHistory.items || productHistory.items.length === 0) && (
                    <tr><td colSpan={7} className="p-4 text-center text-muted">No approved purchases recorded yet for this variety.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <ModalLoader compact title="Fetching purchase history..." subtitle="Loading approved purchases for this variety" />
        )}
      </Modal>

      <Modal
        open={categoriesModalOpen}
        onClose={() => { setCategoriesModalOpen(false); setCategoryDropdownOpen(false); }}
        title="Product Categories"
        size="md"
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="manage-product-category" className="block text-xs font-semibold text-muted">Select Category</label>
            <div>
              <button
                ref={categoryDropdownButtonRef}
                id="manage-product-category"
                type="button"
                aria-haspopup="listbox"
                aria-expanded={categoryDropdownOpen}
                onClick={() => setCategoryDropdownOpen((open) => !open)}
                className="flex h-10 w-full items-center justify-between rounded-md border border-border bg-surface px-3 text-sm text-main transition-colors hover:border-truffle/60 focus:border-truffle focus:outline-none"
              >
                <span>{selectedCategory ? `${selectedCategory.name}${selectedCategory.isActive === false ? ' (Inactive)' : ''}` : 'Select category'}</span>
                <LuChevronDown className={`h-4 w-4 text-muted transition-transform ${categoryDropdownOpen ? 'rotate-180' : ''}`} />
              </button>
              {categoryDropdownOpen && categoryDropdownPosition && typeof document !== 'undefined' && createPortal(
                <div
                  role="listbox"
                  aria-labelledby="manage-product-category"
                  style={{ top: categoryDropdownPosition.top, left: categoryDropdownPosition.left, width: categoryDropdownPosition.width, maxHeight: categoryDropdownPosition.maxHeight }}
                  className="fixed z-[60] overflow-y-auto rounded-md border border-border bg-surface py-1 shadow-lg"
                >
                  {managedCategories.map((category) => {
                    const key = String(category.id || category.name);
                    const isSelected = selectedCategory && key === String(selectedCategory.id || selectedCategory.name);
                    return (
                      <button
                        key={key}
                        type="button"
                        role="option"
                        aria-selected={Boolean(isSelected)}
                        onClick={() => { setSelectedCategoryKey(key); setCategoryDropdownOpen(false); }}
                        className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm transition-colors hover:bg-surface-alt ${isSelected ? 'bg-surface-alt font-semibold text-main' : 'text-muted'}`}
                      >
                        <span>{category.name}</span>
                        {category.isActive === false && <span className="text-xs text-danger">Inactive</span>}
                      </button>
                    );
                  })}
                </div>,
                document.body
              )}
            </div>
            {selectedCategory && (() => {
              const c = selectedCategory;
              const isInactive = c.isActive === false;
              return (
                <div className="flex items-center justify-between rounded-lg border border-border bg-surface-alt px-3 py-2">
                  <span className={`text-sm font-medium ${isInactive ? 'text-danger' : 'text-main'}`}>{c.name}</span>
                  <div className="flex items-center gap-2">
                    {c.id && can('inventory.edit') && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          icon={LuPencil}
                          disabled={isInactive}
                          onClick={() => { setCatEditing(c); setCatEditName(c.name); }}
                        >
                          Rename
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setCategoryStatusTarget({ ...c, nextActive: isInactive })}
                        >
                          {isInactive ? (
                            <span className="relative mr-1 inline-flex h-4 w-4 items-center justify-center">
                              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#388E3C] opacity-60" />
                              <LuPower className="relative h-4 w-4 text-[#2E7D32]" />
                            </span>
                          ) : (
                            <LuPowerOff className="mr-1 h-4 w-4" />
                          )}
                          {isInactive ? 'Activate' : 'Deactivate'}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="flex items-center gap-2 border-t border-border pt-3">
            <input
              type="text"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="New category..."
              className="flex-1 h-8 rounded-lg border border-border bg-surface px-3 text-xs text-main placeholder:text-muted focus:border-truffle focus:outline-none"
            />
            <Button
              size="sm"
              loading={catSaving}
              onClick={async () => {
                const name = catName.trim();
                if (!name) return;
                const code = name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase() || 'CAT';
                setCatSaving(true);
                try {
                  await dispatch(createProductCategoryThunk({ name, code })).unwrap();
                  setCatName('');
                  dispatch(pushToast({ type: 'success', message: 'Category added.' }));
                } catch (err) {
                  dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to add category.' }));
                } finally {
                  setCatSaving(false);
                }
              }}
            >
              Add Category
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(categoryStatusTarget)}
        onClose={() => !categoryStatusSaving && setCategoryStatusTarget(null)}
        title={categoryStatusTarget?.nextActive ? 'Activate Category' : 'Deactivate Category'}
        size="sm"
      >
        {categoryStatusTarget && (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              {categoryStatusTarget.nextActive
                ? `Activate “${categoryStatusTarget.name}”? Products in this category can be selected again.`
                : `Deactivate “${categoryStatusTarget.name}”? This category will no longer be available for new product selections.`}
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={categoryStatusSaving} onClick={() => setCategoryStatusTarget(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                variant={categoryStatusTarget.nextActive ? 'primary' : 'danger'}
                loading={categoryStatusSaving}
                onClick={async () => {
                  setCategoryStatusSaving(true);
                  try {
                    await dispatch(updateProductCategoryThunk({ id: categoryStatusTarget.id, isActive: categoryStatusTarget.nextActive })).unwrap();
                    dispatch(pushToast({ type: 'success', message: `Category “${categoryStatusTarget.name}” ${categoryStatusTarget.nextActive ? 'activated' : 'deactivated'}.` }));
                    setCategoryStatusTarget(null);
                  } catch (err) {
                    dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to update category.' }));
                  } finally {
                    setCategoryStatusSaving(false);
                  }
                }}
              >
                Confirm {categoryStatusTarget.nextActive ? 'Activate' : 'Deactivate'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(catEditing)} onClose={() => !catEditSaving && setCatEditing(null)} title={`Edit Category — ${catEditing?.name || ''}`} size="sm">
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!catEditing?.id || !catEditName.trim()) return;
            setCatEditSaving(true);
            try {
              await dispatch(updateProductCategoryThunk({ id: catEditing.id, name: catEditName.trim() })).unwrap();
              dispatch(pushToast({ type: 'success', message: 'Category renamed.' }));
              setCatEditing(null);
            } catch (err) {
              dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to rename category.' }));
            } finally {
              setCatEditSaving(false);
            }
          }}
        >
          <Input label="Category Name" required value={catEditName} onChange={(e) => setCatEditName(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCatEditing(null)} disabled={catEditSaving}>Cancel</Button>
            <Button type="submit" loading={catEditSaving}>Save</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!statusTarget}
        onClose={() => !statusSaving && setStatusTarget(null)}
        title={statusTarget?.status === 'Active' ? 'Deactivate Product Variety' : 'Activate Product Variety'}
        size="sm"
      >
        {statusTarget && (
          <div className="space-y-3 text-xs">
            <p className="text-main">
              {statusTarget.status === 'Active'
                ? `Are you sure you want to deactivate ${statusTarget.name} (${statusTarget.sku})? It will no longer be selectable in new purchases or sales.`
                : `Are you sure you want to activate ${statusTarget.name} (${statusTarget.sku})?`}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setStatusTarget(null)} disabled={statusSaving}>
                Cancel
              </Button>
              <Button
                type="button"
                variant={statusTarget.status === 'Active' ? 'danger' : 'primary'}
                onClick={confirmToggleStatus}
                loading={statusSaving}
              >
                {statusTarget.status === 'Active' ? 'Confirm Deactivate' : 'Confirm Activate'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
