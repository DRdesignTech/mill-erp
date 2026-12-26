import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router';
import {
  LuArrowLeft,
  LuSend,
  LuSave,
  LuWarehouse,
  LuCircleAlert,
} from 'react-icons/lu';
import { customersSelectors, warehousesSelectors } from '@/store/slices/mastersSlice';
import { fetchPartiesThunk, fetchWarehousesThunk } from '@/store/thunks/masterThunks';
import {
  fetchSalesInvoicesThunk,
  createSalesReturnThunk,
} from '@/store/thunks/salesFinanceThunks';
import { fetchReturnableInvoiceDetails } from '@/services/salesFinanceService';
import { pushToast } from '@/store/actions';
import { TODAY_ISO } from '@/utils/constants';
import { formatINR, formatDate, toPaise } from '@/utils/formatters';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import Input from '@/components/ui/Input';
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

export default function SalesReturnFormPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const approvedInvoices = useSelector((state) =>
    state.salesFinance.invoices.filter(
      (i) =>
        i.rawStatus === 'APPROVED' &&
        (i.paymentStatus || '').toUpperCase() !== 'PAID' &&
        i.status !== 'Paid'
    )
  );
  const customersMap = useSelector(customersSelectors.selectEntities);
  const warehouses = useSelector(warehousesSelectors.selectAll);

  const [invoiceId, setInvoiceId] = useState(() => searchParams.get('invoiceId') || '');
  const [returnDate, setReturnDate] = useState(() => new Date().toISOString().slice(0, 10) || TODAY_ISO);
  const [reason, setReason] = useState('');

  const [returnableData, setReturnableData] = useState(null);
  const [loadingLines, setLoadingLines] = useState(false);
  const [linesError, setLinesError] = useState('');

  const [selectedMap, setSelectedMap] = useState({});
  const [qtyMap, setQtyMap] = useState({});
  const [whMap, setWhMap] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    dispatch(fetchPartiesThunk({ type: 'CUSTOMER', pageSize: 100 }));
    dispatch(fetchWarehousesThunk());
    dispatch(fetchSalesInvoicesThunk({ status: 'APPROVED', pageSize: 100 }));
  }, [dispatch]);

  useEffect(() => {
    if (!invoiceId) return undefined;
    let active = true;
    (async () => {
      setLoadingLines(true);
      setLinesError('');
      try {
        const data = await fetchReturnableInvoiceDetails(invoiceId);
        if (!active) return;
        setReturnableData(data);

        const nextSelected = {};
        const nextQty = {};
        const nextWh = {};
        const fallbackWh = warehouses[0]?.id || '';
        (data.lines || []).forEach((line) => {
          nextSelected[line.id] = false;
          nextQty[line.id] = '';
          nextWh[line.id] = line.warehouseId || fallbackWh;
        });
        setSelectedMap(nextSelected);
        setQtyMap(nextQty);
        setWhMap(nextWh);
      } catch (err) {
        if (!active) return;
        setReturnableData(null);
        setLinesError(err?.message || 'Could not load products for this invoice.');
      } finally {
        if (active) setLoadingLines(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [invoiceId, warehouses]);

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

    productLines.forEach((l) => {
      if (!selectedMap[l.id]) return;
      const qty = Number(qtyMap[l.id]) || 0;
      if (qty <= 0) return;
      selectedCount += 1;
      const lineSub = Math.round(qty * toPaise(l.rate));
      const lineTax = Math.round((lineSub * (Number(l.gstRate) || 0)) / 100);
      subtotalPaise += lineSub;
      taxPaise += lineTax;
    });

    return {
      selectedCount,
      subtotalPaise,
      taxPaise,
      netPaise: subtotalPaise + taxPaise,
    };
  }, [productLines, selectedMap, qtyMap]);

  const handleSave = async (submitAfter) => {
    if (!invoiceId) {
      dispatch(pushToast({ type: 'error', message: 'Please select an approved sales invoice first.' }));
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
      const label = l.productName || l.product?.name || 'Product';
      const whId = whMap[l.id] || l.warehouseId || warehouses[0]?.id || '';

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
      if (!whId) {
        dispatch(pushToast({ type: 'error', message: `Select a godown to restock "${label}".` }));
        return;
      }

      lines.push({
        invoiceLineId: l.id,
        warehouseId: whId,
        quantity: qty,
        unit: l.unit,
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
      await dispatch(
        createSalesReturnThunk({
          invoiceId,
          warehouseId: lines[0].warehouseId,
          returnDate,
          reason: reason.trim(),
          lines,
          submit: submitAfter,
        })
      ).unwrap();
      navigate('/sales/returns');
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to create sales return.' }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Create Sales Return"
        subtitle="Select an approved sales invoice, choose the exact products being returned, and pick the godown to restock"
        actions={
          <Button
            variant="outline"
            size="sm"
            icon={LuArrowLeft}
            onClick={() => navigate('/sales/returns')}
          >
            Back to Returns
          </Button>
        }
      />

      {/* Step 1: Invoice & Return Details */}
      <Card title="1. Select Sales Invoice & Return Details">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="sm:col-span-2 lg:col-span-2">
            <Select
              label="Approved Sales Invoice"
              required
              placeholder="Choose an approved sales invoice..."
              value={invoiceId}
              onChange={(e) => {
                const nextId = e.target.value;
                setInvoiceId(nextId);
                if (!nextId) {
                  setReturnableData(null);
                  setLinesError('');
                  setSelectedMap({});
                  setQtyMap({});
                  setWhMap({});
                }
              }}
              options={approvedInvoices.map((inv) => ({
                value: inv.id,
                label: `${inv.invoiceNumber} — ${inv.customer?.name || customersMap[inv.customerId]?.name || ''} (${formatDate(inv.date)} • ${formatINR(inv.grandTotalPaise)})`,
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
              placeholder="e.g. Damaged bags, quality issue, or customer order cancellation"
            />
          </div>
        </div>

        {returnableData?.invoice && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-border bg-surface-alt/40 p-3 text-xs">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Customer</p>
              <p className="font-semibold text-main mt-0.5 truncate">
                {returnableData.invoice.customer?.name || '—'}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Invoice Date</p>
              <p className="font-semibold text-main mt-0.5 tabular-nums-slashed">
                {formatDate(returnableData.invoice.invoiceDate)}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Grand Total</p>
              <p className="font-semibold text-main mt-0.5 tabular-nums-slashed">
                {formatINR(toPaise(returnableData.invoice.grandTotal))}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Balance Due</p>
              <p className="font-semibold text-accent mt-0.5 tabular-nums-slashed">
                {formatINR(toPaise(returnableData.invoice.balanceAmount))}
              </p>
            </div>
          </div>
        )}
      </Card>

      {/* Step 2: Select Products to Return */}
      <Card
        title="2. Select Products to Return"
        subtitle="Tick the product(s) from this invoice being returned by the customer and enter the return quantity"
      >
        {!invoiceId ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center text-xs text-muted">
            Select an approved sales invoice above to list all its products for return.
          </div>
        ) : loadingLines ? (
          <div className="space-y-3 py-2">
            <ModalLoader compact title="Loading invoice products..." subtitle="Fetching sold quantities and restock godowns" />
            <Skeleton rows={3} />
          </div>
        ) : linesError ? (
          <div className="rounded-xl border border-danger/30 bg-danger-soft/40 p-4 text-xs text-danger flex items-center gap-2">
            <LuCircleAlert className="h-4 w-4 shrink-0" />
            <span>{linesError}</span>
          </div>
        ) : productLines.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted">
            No product lines found on this invoice.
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
                  <th className="p-3 text-right whitespace-nowrap">Sold Qty</th>
                  <th className="p-3 text-right whitespace-nowrap">Returnable</th>
                  <th className="p-3 text-left w-52 whitespace-nowrap">Restock Into Godown</th>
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
                  const qtyNum = isChecked ? Number(qtyMap[l.id]) || 0 : 0;
                  const lineSub = Math.round(qtyNum * toPaise(l.rate));
                  const lineTax = Math.round((lineSub * (Number(l.gstRate) || 0)) / 100);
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
                          aria-label={`Select ${l.productName || 'product'}`}
                          className="h-4 w-4 rounded accent-[#303B2E] cursor-pointer disabled:cursor-not-allowed"
                        />
                      </td>
                      <td className="p-3">
                        <p className="font-semibold text-main">{l.productName || l.product?.name || '—'}</p>
                        <p className="text-[11px] text-muted">{l.product?.code || ''}</p>
                      </td>
                      <td className="p-3 text-right tabular-nums-slashed whitespace-nowrap">
                        <p className="font-medium text-main">{l.soldQty} {formatUnit(l.unit)}</p>
                        {Number(l.alreadyReturnedQty) > 0 && (
                          <p className="text-[10px] text-warning">Returned: {l.alreadyReturnedQty}</p>
                        )}
                      </td>
                      <td className="p-3 text-right tabular-nums-slashed whitespace-nowrap font-bold text-main">
                        {l.returnableQty} {formatUnit(l.unit)}
                      </td>
                      <td className="p-3">
                        <select
                          disabled={!isChecked}
                          value={whMap[l.id] || ''}
                          onChange={(e) => setWhMap((prev) => ({ ...prev, [l.id]: e.target.value }))}
                          className="h-8 w-full rounded-lg border border-border bg-surface px-2 text-xs text-main disabled:opacity-50"
                        >
                          {warehouses.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3 text-right tabular-nums-slashed whitespace-nowrap">
                        <p className="font-medium text-main">{formatINR(toPaise(l.rate))}</p>
                        {Number(l.gstRate) > 0 && (
                          <p className="text-[10px] text-muted">+{l.gstRate}% GST</p>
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
              On approval, customer receivable is reduced, returned items are removed from the active invoice payable, and stock is automatically restocked into the selected godown(s).
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            <Button type="button" variant="outline" onClick={() => navigate('/sales/returns')}>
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
  );
}
