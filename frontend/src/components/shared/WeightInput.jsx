import { UNITS } from '@/utils/constants';
import { convertToKg } from '@/utils/formatters';
import { useSelector } from 'react-redux';
import Select from '@/components/ui/Select';

export default function WeightInput({
  label = 'Quantity & Unit',
  quantity = '',
  unit = 'Quintal',
  onQuantityChange,
  onUnitChange,
  required = false,
  error,
  showKgPreview = true,
}) {
  const bagWeightKg = useSelector((state) => state.admin?.companySettings?.bagWeightKg || 50);
  const eqKg = convertToKg(quantity || 0, unit, bagWeightKg);

  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label className="text-xs font-medium text-main flex items-center gap-1">
          <span>{label}</span>
          {required && <span className="text-danger">*</span>}
        </label>
      )}
      <div className="flex gap-1.5 min-w-0">
        <input
          type="number"
          step="0.001"
          min="0"
          value={quantity}
          onChange={(e) => onQuantityChange?.(e.target.value)}
          placeholder="0.000"
          className={`flex-1 min-w-0 w-full h-9 rounded-lg border bg-surface px-2.5 text-sm text-main text-right tabular-nums-slashed focus:outline-none focus:ring-2 focus:ring-accent/40 ${
            error ? 'border-danger' : 'border-border'
          }`}
        />
        <Select
          value={unit}
          options={UNITS.map((u) => ({ value: u.value, label: u.label }))}
          onChange={(e) => onUnitChange?.(e.target.value)}
          aria-label="Unit of measurement"
          containerClassName="shrink-0 w-28"
        />
      </div>
      {error ? (
        <p className="text-xs text-danger">{error}</p>
      ) : showKgPreview ? (
        <p className="text-[11px] text-muted tabular-nums-slashed">
          Equivalent weight: {eqKg.toFixed(3)} KG {unit === 'Bags' ? `(${bagWeightKg} kg/bag)` : ''}
        </p>
      ) : null}
    </div>
  );
}
