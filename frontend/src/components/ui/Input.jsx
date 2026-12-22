import { forwardRef, useContext } from 'react';
import { getFieldIcon, getFieldPlaceholder, ModalFormContext } from './modalFieldPresentation';

const Input = forwardRef(function Input(
  {
    label,
    error,
    helperText,
    required = false,
    id,
    className = '',
    containerClassName = '',
    prefix,
    suffix,
    placeholder: placeholderProp,
    ...props
  },
  ref
) {
  const inputId = id || props.name;
  const inModalForm = useContext(ModalFormContext);
  const FieldIcon = inModalForm ? getFieldIcon(label) : null;
  const placeholder = placeholderProp ?? (
    inModalForm && !props.disabled ? getFieldPlaceholder(label, props.type || 'text') : undefined
  );
  const isNumberInput = props.type === 'number';
  const rawValue = props.value;
  const isZeroPrefill =
    isNumberInput &&
    !props.disabled &&
    (rawValue === 0 || rawValue === '0' || rawValue === '0.0' || rawValue === '0.00' || rawValue === '0.000');
  const finalValue = isZeroPrefill ? '' : rawValue;
  const inputProps = rawValue !== undefined ? { ...props, value: finalValue } : props;

  return (
    <div className={`flex flex-col gap-1 ${containerClassName}`}>
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-main flex items-center gap-1">
          {FieldIcon ? (
            <>
              <FieldIcon className="h-3.5 w-3.5 shrink-0 text-truffle" aria-hidden="true" />
              <span>{label}</span>
            </>
          ) : label}
          {required && <span className="text-danger" aria-hidden="true">*</span>}
        </label>
      )}
      <div className="relative flex items-center">
        {prefix && (
          <span className="absolute left-3 text-xs text-muted pointer-events-none select-none">
            {prefix}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={Boolean(error)}
          placeholder={placeholder}
          className={`w-full h-9 rounded-lg border bg-surface px-3 text-sm text-main placeholder:text-muted/70 transition-colors focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent disabled:bg-oatmeal/30 disabled:cursor-not-allowed ${
            prefix ? 'pl-8' : ''
          } ${suffix ? 'pr-9' : ''} ${error ? 'border-danger focus:ring-danger/40 focus:border-danger' : 'border-border'} ${className}`}
          {...inputProps}
        />
        {suffix && (
          <span className="absolute right-2.5 flex items-center text-muted">
            {suffix}
          </span>
        )}
      </div>
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : helperText ? (
        <p className="text-xs text-muted">{helperText}</p>
      ) : null}
    </div>
  );
});

export default Input;
