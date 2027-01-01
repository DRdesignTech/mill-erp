import { useState, useMemo, useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuSearch, LuChevronDown, LuPlus } from 'react-icons/lu';
import { vendorsSelectors, customersSelectors, saveVendorThunk, saveCustomerThunk } from '@/store/slices/mastersSlice';
import { masterService } from '@/services/masterService';
import { getAccessToken } from '@/services/apiClient';
import { pushToast } from '@/store/actions';
import { PAYMENT_TERMS } from '@/utils/constants';
import { isValidGSTIN, isValidMobile, isValidPAN } from '@/utils/validators';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import MoneyInput from '@/components/shared/MoneyInput';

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
  const [newContactPerson, setNewContactPerson] = useState('');
  const [newMobile, setNewMobile] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newGstin, setNewGstin] = useState('');
  const [newPan, setNewPan] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newShippingAddress, setNewShippingAddress] = useState('');
  const [newPaymentTerms, setNewPaymentTerms] = useState('15 Days');
  const [newCreditLimitPaise, setNewCreditLimitPaise] = useState(50000000);
  const [quickErrors, setQuickErrors] = useState({});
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

  const resetQuickForm = () => {
    setNewName('');
    setNewContactPerson('');
    setNewMobile('');
    setNewEmail('');
    setNewGstin('');
    setNewPan('');
    setNewAddress('');
    setNewShippingAddress('');
    setNewPaymentTerms('15 Days');
    setNewCreditLimitPaise(50000000);
    setQuickErrors({});
  };

  const handleQuickSave = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!newName.trim()) errs.name = 'Name is required';
    if (!isValidMobile(newMobile)) errs.mobile = 'Enter valid 10-digit mobile';
    if (!isValidGSTIN(newGstin)) errs.gstin = 'Invalid 15-character GSTIN';
    if (!isValidPAN(newPan)) errs.pan = 'Invalid 10-character PAN (e.g. ABCDE1234F)';
    if (Object.keys(errs).length) {
      setQuickErrors(errs);
      return;
    }

    setSaving(true);
    try {
      const cleanedGstin = newGstin.trim().toUpperCase();
      const cleanedPan = newPan.trim().toUpperCase();
      const addr = newAddress.trim() || 'Gondia, MH';
      const payload = {
        name: newName.trim(),
        contactPerson: newContactPerson.trim() || newName.trim(),
        mobile: newMobile.trim(),
        email: newEmail.trim() || undefined,
        gstin: cleanedGstin,
        pan: cleanedPan,
        address: addr,
        billingAddress: addr,
        shippingAddress: newShippingAddress.trim() || addr,
        stateCode: cleanedGstin ? cleanedGstin.slice(0, 2) : '27',
        paymentTerms: newPaymentTerms,
        openingBalancePaise: 0,
        creditLimitPaise: newCreditLimitPaise,
      };
      const action =
        partyType === 'customer'
          ? await dispatch(saveCustomerThunk(payload)).unwrap()
          : await dispatch(saveVendorThunk(payload)).unwrap();
      onChange?.(action.id, action);
      dispatch(pushToast({ type: 'success', message: `${action.name} added.` }));
      setQuickAddOpen(false);
      resetQuickForm();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || `Failed to add ${partyType}.` }));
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
        onClose={() => {
          setQuickAddOpen(false);
          resetQuickForm();
        }}
        title={`Quick Add ${partyType === 'customer' ? 'Customer' : 'Vendor'}`}
        size="lg"
      >
        <form onSubmit={handleQuickSave} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Name"
              required
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                if (quickErrors.name) setQuickErrors((prev) => ({ ...prev, name: '' }));
              }}
              error={quickErrors.name}
            />
            <Input
              label="Contact Person"
              value={newContactPerson}
              onChange={(e) => setNewContactPerson(e.target.value)}
            />
            <Input
              label="Mobile Number (10 digits)"
              required
              inputMode="numeric"
              maxLength={10}
              value={newMobile}
              onChange={(e) => {
                setNewMobile(e.target.value.replace(/\D/g, '').slice(0, 10));
                if (quickErrors.mobile) setQuickErrors((prev) => ({ ...prev, mobile: '' }));
              }}
              error={quickErrors.mobile}
              placeholder="98XXXXXXXX"
            />
            <Input
              label="Email"
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="name@example.com"
            />
            <Input
              label="GSTIN"
              value={newGstin}
              maxLength={15}
              onChange={(e) => {
                setNewGstin(e.target.value.toUpperCase());
                if (quickErrors.gstin) setQuickErrors((prev) => ({ ...prev, gstin: '' }));
              }}
              error={quickErrors.gstin}
              placeholder="15-character GSTIN"
              className="tabular-nums-slashed uppercase"
            />
            <Input
              label="PAN Card Number"
              value={newPan}
              maxLength={10}
              onChange={(e) => {
                setNewPan(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10));
                if (quickErrors.pan) setQuickErrors((prev) => ({ ...prev, pan: '' }));
              }}
              error={quickErrors.pan}
              placeholder="e.g. ABCDE1234F"
              className="tabular-nums-slashed uppercase"
            />
            <Input
              label="Billing Address"
              value={newAddress}
              onChange={(e) => setNewAddress(e.target.value)}
              placeholder="Enter billing address"
            />
            <Input
              label="Shipping Address (if different)"
              value={newShippingAddress}
              onChange={(e) => setNewShippingAddress(e.target.value)}
              placeholder="Same as billing if blank"
            />
            <Select
              label="Payment Terms"
              options={PAYMENT_TERMS}
              value={newPaymentTerms}
              onChange={(e) => setNewPaymentTerms(e.target.value)}
            />
            <MoneyInput
              label="Credit Limit"
              valuePaise={newCreditLimitPaise}
              onChangePaise={setNewCreditLimitPaise}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setQuickAddOpen(false);
                resetQuickForm();
              }}
            >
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
