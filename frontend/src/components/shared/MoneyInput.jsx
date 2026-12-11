import { useState } from 'react';
import Input from '@/components/ui/Input';
import { toPaise } from '@/utils/formatters';

export default function MoneyInput({
  label,
  valuePaise = 0,
  onChangePaise,
  required = false,
  error,
  disabled = false,
  placeholder = '0.00',
  helperText,
}) {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');

  const displayValue = focused ? draft : valuePaise ? (valuePaise / 100).toFixed(2) : '';

  return (
    <Input
      label={label}
      required={required}
      error={error}
      helperText={helperText}
      disabled={disabled}
      prefix="₹"
      type="number"
      step="0.01"
      min="0"
      value={displayValue}
      placeholder={placeholder}
      className="text-right tabular-nums-slashed"
      onFocus={() => {
        setDraft(valuePaise ? (valuePaise / 100).toFixed(2) : '');
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        const val = e.target.value;
        setDraft(val);
        onChangePaise?.(toPaise(val || 0));
      }}
    />
  );
}
