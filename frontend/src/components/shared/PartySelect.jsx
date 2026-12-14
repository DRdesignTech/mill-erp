import { useState, useMemo, useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuSearch, LuChevronDown, LuPlus } from 'react-icons/lu';
import { vendorsSelectors, customersSelectors, saveVendorThunk, saveCustomerThunk } from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import { getAccessToken } from '@/services/apiClient';
import { pushToast } from '@/store/actions';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';

export default function PartySelect({
  partyType = 'vendor', // 'vendor' | 'customer'
  value,
  onChange,
  label,
  required = false,
  error,
  disabled = false,
  allowQuickAdd = true,
}) {
  const dispatch = useDispatch();
  const vendors = useSelector(vendorsSelectors.selectAll);
  const customers = useSelector(customersSelectors.selectAll);
  const items = partyType === 'customer' ? customers : vendors;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [lookupItems, setLookupItems] = useState([]);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMobile, setNewMobile] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open || !getAccessToken()) return;
    const apiType = partyType === 'customer' ? 'CUSTOMER' : 'VENDOR';
    masterService
      .lookupParties({ type: apiType, q: query.trim() })
      .then((res) => {
        if (Array.isArray(res)) setLookupItems(res);
      })
      .catch(() => {});
  }, [open, query, partyType]);

  const mergedItems = useMemo(() => {
    if (!lookupItems.length) return items;
    const byId = new Map(items.map((i) => [i.id, i]));
    lookupItems.forEach((l) => {
      if (!byId.has(l.id)) byId.set(l.id, l);
    });
    return Array.from(byId.values());
  }, [items, lookupItems]);

  const selected = mergedItems.find((i) => i.id === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return mergedItems;
    return mergedItems.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        (i.mobile && i.mobile.includes(q)) ||
        (i.gstin && i.gstin.toLowerCase().includes(q))
    );
  }, [mergedItems, query]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleQuickSave = async (e) => {
    e.preventDefault();
    if (!newName.trim() || !/^[6-9]\d{9}$/.test(newMobile.trim())) return;
    setSaving(true);
    try {
      const payload = {
        name: newName.trim(),
        contactPerson: newName.trim(),
        mobile: newMobile.trim(),
        address: newAddress.trim() || 'Gondia, MH',
        billingAddress: newAddress.trim() || 'Gondia, MH',
        shippingAddress: newAddress.trim() || 'Gondia, MH',
        stateCode: '27',
        paymentTerms: '15 Days',
        openingBalancePaise: 0,
        creditLimitPaise: 50000000,
      };
      const action =
        partyType === 'customer'
          ? await dispatch(saveCustomerThunk(payload)).unwrap()
          : await dispatch(saveVendorThunk(payload)).unwrap();
      onChange?.(action.id, action);
      dispatch(pushToast({ type: 'success', message: `${action.name} added.` }));
      setQuickAddOpen(false);
      setNewName('');
      setNewMobile('');
      setNewAddress('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-1 relative" ref={containerRef}>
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
        className={`h-9 w-full rounded-md border bg-surface px-3 text-sm text-left flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-accent/40 disabled:opacity-60 cursor-pointer ${
          error ? 'border-danger' : 'border-border'
        }`}
      >
        <span className={`truncate ${selected ? 'text-main' : 'text-muted'}`}>
          {selected ? `${selected.name} (${selected.mobile})` : `Select ${partyType}...`}
        </span>
        <LuChevronDown className={`h-4 w-4 text-muted shrink-0 transition-transform duration-150 ${open ? 'rotate-180 text-accent' : ''}`} />
      </button>

      {open && (
        <div className="absolute top-full left-0 right-0 z-20 mt-1 rounded-md border border-border bg-surface shadow-lg overflow-hidden">
          <div className="p-2 border-b border-border flex items-center gap-1.5">
            <LuSearch className="h-3.5 w-3.5 text-muted shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${partyType} name, mobile, GSTIN...`}
              className="w-full text-xs bg-transparent text-main focus:outline-none"
            />
            {allowQuickAdd && (
              <Button
                size="xs"
                variant="outline"
                icon={LuPlus}
                onClick={() => {
                  setOpen(false);
                  setQuickAddOpen(true);
                }}
              >
                New
              </Button>
            )}
          </div>
          <ul className="max-h-52 overflow-y-auto divide-y divide-border/50">
            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-xs text-muted text-center">No matching {partyType}</li>
            ) : (
              filtered.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange?.(item.id, item);
                      setOpen(false);
                      setQuery('');
                    }}
                    className={`w-full px-3 py-2 text-left text-xs hover:bg-surface-alt flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      item.id === value
                        ? 'bg-[#303B2E]/10 text-[#303B2E] dark:bg-[#46563D]/40 dark:text-[#FFAD5A] font-semibold'
                        : 'text-main'
                    }`}
                  >
                    <span className="truncate">{item.name}</span>
                    <span className="text-[11px] text-muted shrink-0">{item.mobile}</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}

      {error && <p className="text-xs text-danger">{error}</p>}

      <Modal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        title={`Quick Add ${partyType === 'customer' ? 'Customer' : 'Vendor'}`}
        size="sm"
      >
        <form onSubmit={handleQuickSave} className="space-y-3">
          <Input label="Name" required value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Input
            label="Mobile Number (10 digits)"
            required
            value={newMobile}
            onChange={(e) => setNewMobile(e.target.value)}
            placeholder="98XXXXXXXX"
          />
          <Input label="Address" value={newAddress} onChange={(e) => setNewAddress(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setQuickAddOpen(false)}>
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
