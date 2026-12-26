import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import {
  LuArrowLeft,
  LuSend,
  LuSave,
  LuWarehouse,
  LuCircleAlert,
  LuPackageCheck,
} from 'react-icons/lu';
import {
  vendorsSelectors,
  warehousesSelectors,
  fetchPartiesThunk,
  fetchWarehousesThunk,
} from '@/store/slices/mastersSlice';
import {
  fetchPurchasesThunk,
  fetchPurchaseReturnByIdThunk,
  savePurchaseReturnThunk,
  submitPurchaseReturnThunk,
} from '@/store/thunks/purchaseThunks';
import { fetchReturnablePurchaseDetails } from '@/services/purchaseService';
import { pushToast } from '@/store/actions';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
import Badge from '@/components/ui/Badge';
import ModalLoader from '@/components/ui/ModalLoader';
import Skeleton from '@/components/ui/Skeleton';

function formatUnit(unit) {
  const u = String(unit || '').toUpperCase();
  if (u === 'QUINTAL') return 'Quintal';
  if (u === 'TON') return 'Ton';
  if (u === 'BAG') return 'Bags';
  if (u === 'KG') return 'KG';
  return unit || 'Unit';
}

export default function PurchaseReturnFormPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const isEdit = Boolean(id);

  const approvedPurchases = useSelector((state) =>
    state.purchases.purchases.filter(
      (p) =>
        p.status === 'Approved' &&
        (isEdit ? true : (p.rawPaymentStatus || '').toUpperCase() !== 'PAID' && p.paymentStatus !== 'Paid')
    )
  );
  const vendorsMap = useSelector(vendorsSelectors.selectEntities);
  const warehouses = useSelector(warehousesSelectors.selectAll);

  const [editReturn, setEditReturn] = useState(null);
  const [purchaseId, setPurchaseId] = useState(() => searchParams.get('purchaseId') || '');
  const [returnDate, setReturnDate] = useState(TODAY_ISO);
  const [reason, setReason] = useState('');

  const [returnableData, setReturnableData] = useState(null);
  const [loadingLines, setLoadingLines] = useState(false);
  const [linesError, setLinesError] = useState('');

  // Per purchaseLineId state
  const [selectedMap, setSelectedMap] = useState({});
  const [qtyMap, setQtyMap] = useState({});
  const [whMap, setWhMap] = useState({});
  const [saving, setSaving] = useState(false);
  const [loadingEdit, setLoadingEdit] = useState(isEdit);

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'VENDOR', pageSize: 100 }));
    dispatch(fetchWarehousesThunk());
    dispatch(fetchPurchasesThunk({ status: 'APPROVED', pageSize: 100 }));
  }, [dispatch]);

  // Load existing return if editing
  useEffect(() => {
    if (!isEdit) return;
    let active = true;
    (async () => {
      try {
        const full = await dispatch(fetchPurchaseReturnByIdThunk(id)).unwrap();
        if (!active) return;
        setEditReturn(full);
        setPurchaseId(full.purchaseId);
        setReturnDate(full.returnDate || TODAY_ISO);
        setReason(full.reason || '');
      } catch (err) {
        if (!active) return;
        dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to load purchase return.' }));
      } finally {
        if (active) setLoadingEdit(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dispatch, isEdit, id]);

  // Load returnable product lines whenever purchaseId changes
  useEffect(() => {
    if (!purchaseId) return undefined;
    if (isEdit && !editReturn) return undefined;

    let active = true;
    (async () => {
      setLoadingLines(true);
      setLinesError('');
      try {
        const data = await fetchReturnablePurchaseDetails(purchaseId, isEdit ? id : null);
        if (!active) return;
        setReturnableData(data);

        const nextSelected = {};
        const nextQty = {};
        const nextWh = {};
        const defaultWhFallback = warehouses.find((w) => w.isDefault)?.id || '';

        if (isEdit && editReturn?.lines?.length) {
          const existingByLine = new Map(editReturn.lines.map((l) => [l.purchaseLineId, l]));
          (data.lines || []).forEach((line) => {
            const ex = existingByLine.get(line.id);
            if (ex) {
              nextSelected[line.id] = true;
              nextQty[line.id] = String(ex.quantity);
              nextWh[line.id] = ex.warehouseId || line.defaultWarehouseId || defaultWhFallback;
            } else {
              nextSelected[line.id] = false;
              nextQty[line.id] = '';
              nextWh[line.id] = line.defaultWarehouseId || defaultWhFallback;
            }
          });
        } else {
          (data.lines || []).forEach((line) => {
            nextSelected[line.id] = false;
            nextQty[line.id] = '';
            nextWh[line.id] = line.defaultWarehouseId || defaultWhFallback;
          });
        }

        setSelectedMap(nextSelected);
        setQtyMap(nextQty);
        setWhMap(nextWh);
      } catch (err) {
        if (!active) return;
        setReturnableData(null);
        setLinesError(err?.message || 'Could not load products for this purchase.');
      } finally {
        if (active) setLoadingLines(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [purchaseId, isEdit, id, editReturn, warehouses]);

  const productLines = useMemo(() => returnableData?.lines || [], [returnableData]);

  const selectableLines = useMemo(
    () => productLines.filter((l) => Number(l.returnableQty) > 0),
    [productLines]
  );

  const allSelected =
    selectableLines.length > 0 && selectableLines.every((l) => Boolean(selectedMap[l.id]));

  const toggleAll = () => {
    const target = !allSelected;
    setSelectedMap((prev) => {
      const next = { ...prev };
      selectableLines.forEach((l) => {
        next[l.id] = target;
      });
      return next;
    });
    if (target) {
      setQtyMap((prev) => {
        const next = { ...prev };
        selectableLines.forEach((l) => {
          if (!next[l.id] || Number(next[l.id]) <= 0) {
            next[l.id] = String(Number(l.returnableQty));
          }
        });
        return next;
      });
    }
  };

  const toggleLine = (line) => {
    const nextChecked = !selectedMap[line.id];
    setSelectedMap((prev) => ({ ...prev, [line.id]: nextChecked }));
    if (nextChecked) {
      setQtyMap((prev) => {
        if (prev[line.id] && Number(prev[line.id]) > 0) return prev;
        return { ...prev, [line.id]: String(Number(line.returnableQty)) };
      });
    }
  };

  const totals = useMemo(() => {
    let selectedCount = 0;
    let subtotalPaise = 0;
    let taxPaise = 0;
    let storeDeductionCount = 0;

    productLines.forEach((l) => {
      if (!selectedMap[l.id]) return;
      const qty = Number(qtyMap[l.id]) || 0;
      if (qty <= 0) return;
      selectedCount += 1;
      const ratePaise = toPaise(l.rate);
      const lineSub = Math.round(qty * ratePaise);
      const lineTax = Math.round((lineSub * (Number(l.taxRate) || 0)) / 100);
      subtotalPaise += lineSub;
      taxPaise += lineTax;
      if (Number(l.receivedNotYetReturnedKg) > 0) storeDeductionCount += 1;
    });

    return {
      selectedCount,
      subtotalPaise,
      taxPaise,
      netPaise: subtotalPaise + taxPaise,
      storeDeductionCount,
    };
  }, [productLines, selectedMap, qtyMap]);

  const handleSave = async (submitAfter) => {
    if (!purchaseId) {
      dispatch(pushToast({ type: 'error', message: 'Please select an approved purchase first.' }));
      return;
    }
    if (!reason.trim() || reason.trim().length < 3) {
      dispatch(pushToast({ type: 'error', message: 'Please enter a reason for return (min 3 characters).' }));
      return;
    }

    const lines = [];
    for (const l of productLines) {
      if (!selectedMap[l.id]) continue;
      const qty = Number(qtyMap[l.id]) || 0;
      const maxQty = Number(l.returnableQty) || 0;
      const label = l.product?.name || 'Product';

      if (qty <= 0) {
        dispatch(pushToast({ type: 'error', message: `Enter a return quantity > 0 for "${label}".` }));
        return;
      }
      if (qty > maxQty + 1e-6) {
        dispatch(
          pushToast({
            type: 'error',
            message: `Return quantity for "${label}" cannot exceed returnable quantity (${maxQty} ${formatUnit(l.unit)}).`,
          })
        );
        return;
      }

      const whId = whMap[l.id] || '';
      if (Number(l.receivedNotYetReturnedKg) > 0 && !whId) {
        dispatch(
          pushToast({
            type: 'error',
            message: `Select a godown to deduct stock from for "${label}" (material is already received in store).`,
          })
        );
        return;
      }

      lines.push({
        purchaseLineId: l.id,
        warehouseId: whId || null,
        quantity: qty,
        rate: Number(l.rate).toFixed(2),
      });
    }

    if (lines.length === 0) {
      dispatch(
        pushToast({
          type: 'error',
          message: 'Please select at least one product to return and enter its return quantity.',
        })
      );
      return;
    }

    setSaving(true);
    try {
      const saved = await dispatch(
        savePurchaseReturnThunk({
          isEdit,
          id: editReturn?.id,
          version: editReturn?.version,
          purchaseId,
          returnDate,
          reason: reason.trim(),
          lines,
        })
      ).unwrap();

      if (submitAfter) {
        await dispatch(submitPurchaseReturnThunk({ id: saved.id })).unwrap();
      }
      navigate('/purchase-returns');
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to save purchase return.' }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={isEdit ? `Edit Purchase Return${editReturn?.returnNumber ? ` — ${editReturn.returnNumber}` : ''}` : 'Create Purchase Return'}
        subtitle="Select an approved purchase, choose the exact products to return, and pick the godown to deduct from"
        actions={
          <Button
            variant="outline"
            size="sm"
            icon={LuArrowLeft}
            onClick={() => navigate('/purchase-returns')}
          >
            Back to Returns
          </Button>
        }
      />

      {loadingEdit ? (
        <Card>
          <ModalLoader title="Loading purchase return..." subtitle="Fetching voucher details and product lines" />
        </Card>
      ) : (
        <div className="space-y-4">
          {/* Step 1: Select Purchase & Details */}
          <Card title="1. Select Purchase & Return Details">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="sm:col-span-2 lg:col-span-2">
                <Select
                  label="Approved Purchase Voucher"
                  required
                  disabled={isEdit}
                  placeholder="Choose an approved purchase to return..."
                  value={purchaseId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setPurchaseId(nextId);
                    if (!nextId) {
                      setReturnableData(null);
                      setLinesError('');
                      setSelectedMap({});
                      setQtyMap({});
                      setWhMap({});
                    }
                  }}
                  options={approvedPurchases.map((p) => ({
                    value: p.id,
                    label: `${p.voucherNumber} — ${p.vendor?.name || vendorsMap[p.vendorId]?.name || ''} (${formatDate(p.purchaseDate)} • ${formatINR(p.netPayablePaise || toPaise(p.netPayable))})`,
                  }))}
                />
              </div>
              <Input
                label="Return Date"
                type="date"
                required
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
              />
              <div className="sm:col-span-2 lg:col-span-3">
                <Input
                  label="Reason for Return"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Excess moisture, damaged bags, or quality mismatch"
                />
              </div>
            </div>

            {returnableData?.purchase && (
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-border bg-surface-alt/40 p-3 text-xs">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Vendor</p>
                  <p className="font-semibold text-main mt-0.5 truncate">
                    {returnableData.purchase.vendor?.name || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Purchase Date</p>
                  <p className="font-semibold text-main mt-0.5 tabular-nums-slashed">
                    {formatDate(returnableData.purchase.purchaseDate)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Vendor Bill #</p>
                  <p className="font-semibold text-main mt-0.5">
                    {returnableData.purchase.billNumber || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Net Payable</p>
                  <p className="font-semibold text-main mt-0.5 tabular-nums-slashed">
                    {formatINR(toPaise(returnableData.purchase.netPayable))}
                  </p>
                </div>
              </div>
            )}
          </Card>

          {/* Step 2: Select Products to Return */}
          <Card
            title="2. Select Products to Return"
            subtitle="Tick the product(s) from this purchase that you want to return and enter the return quantity"
          >
            {!purchaseId ? (
              <div className="rounded-xl border border-dashed border-border p-10 text-center text-xs text-muted">
                Select an approved purchase voucher above to list all its products for return.
              </div>
            ) : loadingLines ? (
              <div className="space-y-3 py-2">
                <ModalLoader compact title="Loading purchase products..." subtitle="Checking delivered quantities and godown stock" />
                <Skeleton rows={3} />
              </div>
            ) : linesError ? (
              <div className="rounded-xl border border-danger/30 bg-danger-soft/40 p-4 text-xs text-danger flex items-center gap-2">
                <LuCircleAlert className="h-4 w-4 shrink-0" />
                <span>{linesError}</span>
              </div>
            ) : productLines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted">
                No product lines found on this purchase.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-surface-alt border-b border-border text-muted">
                    <tr>
                      <th className="p-3 text-center w-10">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={toggleAll}
                          aria-label="Select all returnable products"
                          className="h-4 w-4 rounded accent-[#303B2E] cursor-pointer"
                        />
                      </th>
                      <th className="p-3 text-left">Product</th>
                      <th className="p-3 text-right whitespace-nowrap">Purchased</th>
                      <th className="p-3 text-right whitespace-nowrap">Returnable</th>
                      <th className="p-3 text-left whitespace-nowrap">Store / Received Status</th>
                      <th className="p-3 text-left w-48 whitespace-nowrap">Return From Godown</th>
                      <th className="p-3 text-right whitespace-nowrap">Rate</th>
                      <th className="p-3 text-right w-44 whitespace-nowrap">Return Qty</th>
                      <th className="p-3 text-right whitespace-nowrap">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {productLines.map((l) => {
                      const isChecked = Boolean(selectedMap[l.id]);
                      const returnableNum = Number(l.returnableQty) || 0;
                      const isDisabled = returnableNum <= 0;
                      const receivedKg = Number(l.receivedNotYetReturnedKg) || 0;
                      const qtyNum = isChecked ? Number(qtyMap[l.id]) || 0 : 0;
                      const lineSub = Math.round(qtyNum * toPaise(l.rate));
                      const lineTax = Math.round((lineSub * (Number(l.taxRate) || 0)) / 100);
                      const lineTotalPaise = lineSub + lineTax;

                      return (
                        <tr
                          key={l.id}
                          className={`transition-colors ${
                            isChecked ? 'bg-accent/5' : isDisabled ? 'opacity-50 bg-surface-alt/20' : 'hover:bg-surface-alt/30'
                          }`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              disabled={isDisabled}
                              checked={isChecked}
                              onChange={() => toggleLine(l)}
                              aria-label={`Select ${l.product?.name || 'product'}`}
                              className="h-4 w-4 rounded accent-[#303B2E] cursor-pointer disabled:cursor-not-allowed"
                            />
                          </td>
                          <td className="p-3">
                            <p className="font-semibold text-main">{l.product?.name || '—'}</p>
                            <p className="text-[11px] text-muted">
                              {l.product?.code || ''}{l.product?.category?.name ? ` • ${l.product.category.name}` : ''}
                            </p>
                          </td>
                          <td className="p-3 text-right tabular-nums-slashed whitespace-nowrap">
                            <p className="font-medium text-main">{l.purchasedQty} {formatUnit(l.unit)}</p>
                            {Number(l.alreadyReturnedQty) > 0 && (
                              <p className="text-[10px] text-warning">Returned: {l.alreadyReturnedQty}</p>
                            )}
                          </td>
                          <td className="p-3 text-right tabular-nums-slashed whitespace-nowrap font-bold text-main">
                            {l.returnableQty} {formatUnit(l.unit)}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {receivedKg > 0 ? (
                              <div className="space-y-0.5">
                                <Badge tone="success" className="!text-[10px] !px-1.5">
                                  <LuPackageCheck className="h-3 w-3 mr-1 inline" />
                                  {l.receivedNotYetReturnedKg} KG in store
                                </Badge>
                                {l.receivedByWarehouse?.length > 0 && (
                                  <p className="text-[10px] text-muted">
                                    {l.receivedByWarehouse.map((w) => `${w.warehouseName} (${w.receivedKg} KG)`).join(', ')}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <Badge tone="neutral" className="!text-[10px] !px-1.5">
                                Not received yet
                              </Badge>
                            )}
                          </td>
                          <td className="p-3">
                            <select
                              disabled={!isChecked}
                              value={whMap[l.id] || ''}
                              onChange={(e) => setWhMap((prev) => ({ ...prev, [l.id]: e.target.value }))}
                              className="h-8 w-full rounded-lg border border-border bg-surface px-2 text-xs text-main disabled:opacity-50"
                            >
                              <option value="">
                                {receivedKg > 0 ? 'Select godown (required)' : 'None (unreceived)'}
                              </option>
                              {warehouses.map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="p-3 text-right tabular-nums-slashed whitespace-nowrap">
                            <p className="font-medium text-main">{formatINR(toPaise(l.rate))}</p>
                            {Number(l.taxRate) > 0 && (
                              <p className="text-[10px] text-muted">+{l.taxRate}% GST</p>
                            )}
                          </td>
                          <td className="p-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <input
                                type="number"
                                step="0.001"
                                min="0"
                                max={l.returnableQty}
                                disabled={!isChecked}
                                value={qtyMap[l.id] ?? ''}
                                placeholder="0"
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setQtyMap((prev) => ({ ...prev, [l.id]: val }));
                                  if (Number(val) > 0 && !selectedMap[l.id]) {
                                    setSelectedMap((prev) => ({ ...prev, [l.id]: true }));
                                  }
                                }}
                                className="h-8 w-24 rounded-lg border border-border bg-surface px-2 text-right text-xs text-main tabular-nums-slashed disabled:opacity-50"
                              />
                              <button
                                type="button"
                                disabled={isDisabled}
                                onClick={() => {
                                  setSelectedMap((prev) => ({ ...prev, [l.id]: true }));
                                  setQtyMap((prev) => ({ ...prev, [l.id]: String(Number(l.returnableQty)) }));
                                }}
                                className="h-8 px-2 rounded-lg border border-border bg-surface-alt text-[11px] font-semibold text-main hover:border-accent disabled:opacity-40 cursor-pointer"
                                title="Return full remaining quantity"
                              >
                                Full
                              </button>
                            </div>
                          </td>
                          <td className="p-3 text-right tabular-nums-slashed whitespace-nowrap font-bold text-main">
                            {isChecked && qtyNum > 0 ? formatINR(lineTotalPaise) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Step 3: Summary & Save */}
          <Card>
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <span>
                    Selected Products: <strong className="text-main">{totals.selectedCount}</strong>
                  </span>
                  <span>
                    Goods Value: <strong className="text-main tabular-nums-slashed">{formatINR(totals.subtotalPaise)}</strong>
                  </span>
                  <span>
                    GST: <strong className="text-main tabular-nums-slashed">{formatINR(totals.taxPaise)}</strong>
                  </span>
                  <span className="text-sm">
                    Net Return: <strong className="text-accent tabular-nums-slashed">{formatINR(totals.netPaise)}</strong>
                  </span>
                </div>
                <p className="text-[11px] text-muted flex items-center gap-1.5">
                  <LuWarehouse className="h-3.5 w-3.5 shrink-0 text-truffle" />
                  {totals.storeDeductionCount > 0
                    ? `On approval, vendor payable is reduced and ${totals.storeDeductionCount} received product(s) will be automatically deducted from the selected godown(s).`
                    : 'On approval, vendor payable is reduced. Any material already received into a godown will be deducted automatically.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => navigate('/purchase-returns')}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  icon={LuSave}
                  loading={saving}
                  disabled={loadingLines}
                  onClick={() => handleSave(false)}
                >
                  Save Draft
                </Button>
                <Button
                  type="button"
                  icon={LuSend}
                  loading={saving}
                  disabled={loadingLines}
                  onClick={() => handleSave(true)}
                >
                  Save &amp; Submit
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
