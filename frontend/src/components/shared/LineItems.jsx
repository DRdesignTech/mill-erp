import { useSelector } from 'react-redux';
import { LuPlus, LuTrash2 } from 'react-icons/lu';
import { productsSelectors } from '@/store/slices/mastersSlice';
import { UNITS, GST_RATES } from '@/utils/constants';
import { convertToKg, formatINR, toPaise } from '@/utils/formatters';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';

export default function LineItems({
  lines = [],
  onChange,
  showGst = false,
  isIntraState = true,
  stockByProductId = null,
  filterToStocked = false,
}) {
  const products = useSelector(productsSelectors.selectAll);
  const bagWeightKg = useSelector((state) => state.admin?.companySettings?.bagWeightKg || 50);

  const availableProducts = stockByProductId && filterToStocked
    ? products.filter((p) => Number(stockByProductId[p.id] || 0) > 0)
    : products;

  const formatProductOption = (p) => {
    if (!stockByProductId) {
      return { value: p.id, label: `${p.name} (${p.category})` };
    }
    const kg = Number(stockByProductId[p.id] || 0);
    return {
      value: p.id,
      label: `${p.name} — ${kg.toFixed(3)} KG (${(kg / 100).toFixed(2)} Qtl)`,
    };
  };

  const recalcLine = (line) => {
    const qty = Number(line.quantity) || 0;
    const ratePaise = Number(line.ratePaise) || 0;
    const grossPaise = Math.round(qty * ratePaise);
    const discountPaise = Number(line.discountPaise) || 0;
    const taxablePaise = Math.max(0, grossPaise - discountPaise);
    const gstRate = showGst ? Number(line.gstRate) || 0 : 0;
    const gstPaise = Math.round((taxablePaise * gstRate) / 100);
    const cgstPaise = isIntraState ? Math.round(gstPaise / 2) : 0;
    const sgstPaise = isIntraState ? gstPaise - cgstPaise : 0;
    const igstPaise = isIntraState ? 0 : gstPaise;
    const weightKg = convertToKg(qty, line.unit || 'Quintal', bagWeightKg);
    return {
      ...line,
      weightKg,
      amountPaise: grossPaise,
      taxablePaise,
      cgstPaise,
      sgstPaise,
      igstPaise,
      lineTotalPaise: taxablePaise + cgstPaise + sgstPaise + igstPaise,
    };
  };

  const updateLine = (idx, patch) => {
    const next = lines.map((l, i) => (i === idx ? recalcLine({ ...l, ...patch }) : l));
    onChange(next);
  };

  const addLine = () => {
    const first = availableProducts[0] || products[0];
    const base = {
      id: `line-${Date.now()}-${lines.length}`,
      productId: first?.id || '',
      category: first?.category || '',
      productName: first?.name || '',
      hsn: first?.hsn || '100630',
      quantity: 1,
      unit: first?.defaultUnit || 'Quintal',
      ratePaise: first?.defaultRatePerQuintalPaise || 250000,
      discountPaise: 0,
      gstRate: showGst ? first?.gstRate ?? 5 : 0,
    };
    onChange([...lines, recalcLine(base)]);
  };

  const removeLine = (idx) => {
    if (lines.length <= 1) return;
    onChange(lines.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-xs border-collapse">
          <thead className="bg-surface-alt border-b border-border text-main">
            <tr>
              <th className="px-2.5 py-2 text-left min-w-[210px]">Product / Variety *</th>
              <th className="px-2.5 py-2 text-right w-24">Qty *</th>
              <th className="px-2.5 py-2 text-left w-28">Unit</th>
              <th className="px-2.5 py-2 text-right w-28">Weight (KG)</th>
              <th className="px-2.5 py-2 text-right w-28">Rate (₹/Unit) *</th>
              {showGst && <th className="px-2.5 py-2 text-right w-24">Disc (₹)</th>}
              {showGst && <th className="px-2.5 py-2 text-right w-20">GST %</th>}
              <th className="px-2.5 py-2 text-right w-32">Line Total</th>
              <th className="px-2 py-2 w-10"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60 bg-surface">
            {lines.map((line, idx) => {
              const lineStockKg = stockByProductId ? Number(stockByProductId[line.productId] || 0) : null;
              const selectedObj = products.find((p) => p.id === line.productId);
              const lineOptions = [...availableProducts];
              if (
                filterToStocked &&
                selectedObj &&
                !lineOptions.some((p) => p.id === selectedObj.id)
              ) {
                lineOptions.unshift(selectedObj);
              }
              return (
              <tr key={line.id || idx}>
                <td className="p-2">
                  <Select
                    size="sm"
                    placeholder={availableProducts.length === 0 && filterToStocked ? 'No stock in godown' : 'Select variety'}
                    value={line.productId}
                    options={lineOptions.map(formatProductOption)}
                    onChange={(e) => {
                      const p = products.find((item) => item.id === e.target.value);
                      if (!p) return;
                      updateLine(idx, {
                        productId: p.id,
                        category: p.category,
                        productName: p.name,
                        hsn: p.hsn,
                        unit: p.defaultUnit,
                        ratePaise: p.defaultRatePerQuintalPaise,
                        rateInput: p.defaultRatePerQuintalPaise ? String(Number(p.defaultRatePerQuintalPaise) / 100) : '',
                        gstRate: showGst ? p.gstRate : 0,
                      });
                    }}
                  />
                  {stockByProductId && line.productId && lineStockKg !== null && (
                    <p className={`mt-1 text-[10px] tabular-nums-slashed ${lineStockKg <= 0 ? 'text-danger font-medium' : 'text-muted'}`}>
                      {lineStockKg <= 0
                        ? 'No stock in selected godown'
                        : `Available: ${lineStockKg.toFixed(3)} KG (${(lineStockKg / 100).toFixed(2)} Qtl)`}
                    </p>
                  )}
                </td>
                <td className="p-2">
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    value={line.quantity}
                    onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                    className="w-full h-8 rounded border border-border bg-surface px-2 text-right text-xs tabular-nums-slashed"
                  />
                </td>
                <td className="p-2">
                  <Select
                    size="sm"
                    value={line.unit}
                    options={UNITS.map((u) => ({ value: u.value, label: u.label }))}
                    onChange={(e) => updateLine(idx, { unit: e.target.value })}
                  />
                </td>
                <td className="p-2 text-right tabular-nums-slashed text-muted">
                  {Number(line.weightKg || 0).toFixed(3)} KG
                </td>
                <td className="p-2">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="0"
                    value={line.rateInput !== undefined ? line.rateInput : (Number(line.ratePaise || 0) > 0 ? String(Number(line.ratePaise) / 100) : '')}
                    onChange={(e) => {
                      const raw = e.target.value;
                      updateLine(idx, { rateInput: raw, ratePaise: toPaise(raw || 0) });
                    }}
                    className="w-full h-8 rounded border border-border bg-surface px-2 text-right text-xs tabular-nums-slashed"
                  />
                </td>
                {showGst && (
                  <td className="p-2">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={line.discountInput !== undefined ? line.discountInput : (Number(line.discountPaise || 0) > 0 ? String(Number(line.discountPaise) / 100) : '')}
                      onChange={(e) => {
                        const raw = e.target.value;
                        updateLine(idx, { discountInput: raw, discountPaise: toPaise(raw || 0) });
                      }}
                      className="w-full h-8 rounded border border-border bg-surface px-2 text-right text-xs tabular-nums-slashed"
                    />
                  </td>
                )}
                {showGst && (
                  <td className="p-2">
                    <Select
                      size="sm"
                      value={line.gstRate ?? 0}
                      options={GST_RATES.map((r) => ({ value: r, label: `${r}%` }))}
                      onChange={(e) => updateLine(idx, { gstRate: Number(e.target.value) })}
                    />
                  </td>
                )}
                <td className="p-2 text-right font-bold tabular-nums-slashed">
                  {formatINR(showGst ? line.lineTotalPaise : line.amountPaise)}
                </td>
                <td className="p-2 text-center">
                  <button
                    type="button"
                    disabled={lines.length <= 1}
                    onClick={() => removeLine(idx)}
                    aria-label="Remove line"
                    className="text-muted hover:text-danger disabled:opacity-30 cursor-pointer"
                  >
                    <LuTrash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Button type="button" variant="outline" size="xs" icon={LuPlus} onClick={addLine}>
        Add Product Line
      </Button>
    </div>
  );
}
