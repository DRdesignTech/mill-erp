import { useState, useMemo, useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuSearch, LuChevronDown, LuPlus } from 'react-icons/lu';
import { productsSelectors, saveProductThunk } from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import { getAccessToken } from '@/services/apiClient';
import { pushToast } from '@/store/actions';
import { PRODUCT_CATEGORIES } from '@/utils/constants';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';

export default function ProductSelect({
  value,
  onChange,
  label,
  required = false,
  error,
  disabled = false,
  allowQuickAdd = true,
}) {
  const dispatch = useDispatch();
  const products = useSelector(productsSelectors.selectAll);
  const categories = useSelector((state) => state.masters.categories) || PRODUCT_CATEGORIES;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [lookupItems, setLookupItems] = useState([]);
  const [quickOpen, setQuickOpen] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState(categories[0]);
  const [rate, setRate] = useState('4500');
  const [saving, setSaving] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open || !getAccessToken()) return;
    masterService
      .lookupProducts({ q: query.trim() })
      .then((res) => {
        if (Array.isArray(res)) setLookupItems(res);
      })
      .catch(() => {});
  }, [open, query]);

  const mergedProducts = useMemo(() => {
    if (!lookupItems.length) return products;
    const byId = new Map(products.map((p) => [p.id, p]));
    lookupItems.forEach((l) => {
      if (!byId.has(l.id)) byId.set(l.id, l);
    });
    return Array.from(byId.values());
  }, [products, lookupItems]);

  const selected = mergedProducts.find((p) => p.id === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return mergedProducts;
    return mergedProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q))
    );
  }, [mergedProducts, query]);

  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const handleQuickAdd = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const saved = await dispatch(
        saveProductThunk({
          name: name.trim(),
          category,
          sku: `PRD-${Date.now().toString().slice(-4)}`,
          hsn: '100630',
          defaultUnit: 'Quintal',
          gstRate: category === 'Paddy' || category === 'Wheat' ? 0 : 5,
          defaultRatePerQuintalPaise: Math.round((Number(rate) || 3500) * 100),
          minStockKg: 2000,
        })
      ).unwrap();
      onChange?.(saved.id, saved);
      dispatch(pushToast({ type: 'success', message: `${saved.name} added.` }));
      setQuickOpen(false);
      setName('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-1 relative" ref={ref}>
      {label && (
        <label className="text-xs font-medium text-main flex items-center gap-1">
          <span>{label}</span>
          {required && <span className="text-danger">*</span>}
        </label>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`h-9 w-full rounded-md border bg-surface px-3 text-sm text-left flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-accent/40 cursor-pointer ${
          error ? 'border-danger' : 'border-border'
        }`}
      >
        <span className={`truncate ${selected ? 'text-main' : 'text-muted'}`}>
          {selected ? `${selected.name} (${selected.category})` : 'Select variety...'}
        </span>
        <LuChevronDown className={`h-4 w-4 text-muted shrink-0 transition-transform duration-150 ${open ? 'rotate-180 text-accent' : ''}`} />
      </button>

      {open && (
        <div className="absolute top-full left-0 right-0 z-20 mt-1 rounded-md border border-border bg-surface shadow-lg overflow-hidden min-w-[260px]">
          <div className="p-2 border-b border-border flex items-center gap-1.5">
            <LuSearch className="h-3.5 w-3.5 text-muted shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search variety, category, SKU..."
              className="w-full text-xs bg-transparent text-main focus:outline-none"
            />
            {allowQuickAdd && (
              <Button
                size="xs"
                variant="outline"
                icon={LuPlus}
                onClick={() => {
                  setOpen(false);
                  setQuickOpen(true);
                }}
              >
                New
              </Button>
            )}
          </div>
          <ul className="max-h-52 overflow-y-auto divide-y divide-border/50">
            {filtered.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange?.(p.id, p);
                    setOpen(false);
                    setQuery('');
                  }}
                  className={`w-full px-3 py-2 text-left text-xs hover:bg-surface-alt flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    p.id === value
                      ? 'bg-[#303B2E]/10 text-[#303B2E] dark:bg-[#46563D]/40 dark:text-[#FFAD5A] font-semibold'
                      : 'text-main'
                  }`}
                >
                  <span className="truncate">{p.name}</span>
                  <span className="text-[11px] text-muted shrink-0">{p.category}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}

      <Modal open={quickOpen} onClose={() => setQuickOpen(false)} title="Quick Add Product Variety" size="sm">
        <form onSubmit={handleQuickAdd} className="space-y-3">
          <Input label="Variety Name" required value={name} onChange={(e) => setName(e.target.value)} />
          <Select label="Category" options={categories} value={category} onChange={(e) => setCategory(e.target.value)} />
          <Input label="Default Rate (₹ / Quintal)" type="number" value={rate} onChange={(e) => setRate(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setQuickOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save &amp; Select
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
