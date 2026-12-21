import { forwardRef, useState, useRef, useEffect, useCallback, useMemo, useId, useContext } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { LuChevronDown, LuCheck } from 'react-icons/lu';
import { EASE_OUT } from '@/utils/motionConfig';
import { getFieldIcon, ModalFormContext } from './modalFieldPresentation';

const Select = forwardRef(function Select(
  {
    label,
    error,
    helperText,
    required = false,
    options = [],
    placeholder,
    id,
    name,
    value,
    defaultValue = '',
    onChange,
    disabled = false,
    size = 'md',
    className = '',
    containerClassName = '',
    'aria-label': ariaLabel,
  },
  forwardedRef
) {
  const autoId = useId();
  const selectId = id || name || autoId;
  const inModalForm = useContext(ModalFormContext);
  const FieldIcon = inModalForm ? getFieldIcon(label) : null;
  const resolvedPlaceholder = placeholder ?? (
    inModalForm && typeof label === 'string' ? `Select ${label.toLowerCase()}` : undefined
  );
  const isControlled = value !== undefined;
  const [internalVal, setInternalVal] = useState(defaultValue);
  const currentValue = isControlled ? value : internalVal;

  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, width: 180, maxHeight: 240, placement: 'bottom', zIndex: 25 });

  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const setMergedRef = useCallback(
    (node) => {
      triggerRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [forwardedRef]
  );

  const normalizedOptions = useMemo(() => {
    const list = [];
    if (resolvedPlaceholder !== undefined && resolvedPlaceholder !== null && resolvedPlaceholder !== '') {
      list.push({ value: '', label: resolvedPlaceholder, isPlaceholder: true });
    }
    options.forEach((opt) => {
      if (opt !== null && typeof opt === 'object') {
        list.push({ value: opt.value, label: opt.label ?? String(opt.value ?? ''), disabled: Boolean(opt.disabled) });
      } else {
        list.push({ value: opt, label: String(opt ?? '') });
      }
    });
    return list;
  }, [options, resolvedPlaceholder]);

  const selectedIdx = useMemo(
    () => normalizedOptions.findIndex((o) => String(o.value ?? '') === String(currentValue ?? '')),
    [normalizedOptions, currentValue]
  );

  const selectedOption = selectedIdx >= 0 ? normalizedOptions[selectedIdx] : null;
  const displayLabel = selectedOption ? selectedOption.label : resolvedPlaceholder || 'Select...';
  const isPlaceholderShown = !selectedOption || selectedOption.isPlaceholder;

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 4;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.min(248, Math.max(120, openUpward ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, 140);
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const left = Math.min(rect.left, maxLeft);

    const inModal = Boolean(el.closest('[role="dialog"]'));
    setMenuPos({
      top: openUpward ? rect.top - gap : rect.bottom + gap,
      left,
      width,
      maxHeight,
      placement: openUpward ? 'top' : 'bottom',
      zIndex: inModal ? 60 : 25,
    });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    updatePosition();

    const handleOutside = (e) => {
      if (triggerRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const handleScroll = (e) => {
      if (menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const handleResize = () => updatePosition();

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    setHighlightedIdx(selectedIdx >= 0 ? selectedIdx : 0);
  }, [open, selectedIdx]);

  const commitValue = useCallback(
    (opt) => {
      if (!opt || opt.disabled) return;
      if (!isControlled) setInternalVal(opt.value);
      onChange?.({
        target: { value: opt.value, name, id: selectId },
        currentTarget: { value: opt.value, name, id: selectId },
      });
      setOpen(false);
      triggerRef.current?.focus();
    },
    [isControlled, name, onChange, selectId]
  );

  const handleKeyDown = (e) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'Escape' || e.key === 'Tab') {
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((i) => Math.min(normalizedOptions.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setHighlightedIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setHighlightedIdx(normalizedOptions.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (highlightedIdx >= 0 && normalizedOptions[highlightedIdx]) {
        commitValue(normalizedOptions[highlightedIdx]);
      }
    }
  };

  const sizeClass =
    size === 'sm'
      ? 'h-8 px-2.5 text-xs'
      : 'h-9 px-3 text-sm';

  return (
    <div className={`flex flex-col gap-1 ${containerClassName}`}>
      {label && (
        <label htmlFor={selectId} className="text-xs font-medium text-main flex items-center gap-1">
          {FieldIcon ? (
            <>
              <FieldIcon className="h-3.5 w-3.5 shrink-0 text-truffle" aria-hidden="true" />
              <span>{label}</span>
            </>
          ) : label}
          {required && <span className="text-danger" aria-hidden="true">*</span>}
        </label>
      )}

      <button
        ref={setMergedRef}
        id={selectId}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={Boolean(error)}
        onClick={() => !disabled && setOpen((o) => !o)}
        onKeyDown={handleKeyDown}
        className={`w-full ${sizeClass} rounded-md border bg-surface text-left flex items-center justify-between gap-2 transition-colors focus:outline-none focus:ring-2 focus:ring-accent/40 focus:border-accent disabled:bg-oatmeal/30 disabled:cursor-not-allowed cursor-pointer ${
          error ? 'border-danger focus:ring-danger/40 focus:border-danger' : open ? 'border-accent ring-2 ring-accent/25' : 'border-border hover:border-accent/60'
        } ${className}`}
      >
        <span className={`truncate ${isPlaceholderShown ? 'text-muted' : 'text-main'}`}>
          {displayLabel}
        </span>
        <LuChevronDown
          className={`h-4 w-4 text-muted shrink-0 transition-transform duration-150 ${open ? 'rotate-180 text-accent' : ''}`}
          aria-hidden="true"
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                role="listbox"
                aria-labelledby={label ? selectId : undefined}
                initial={{ opacity: 0, y: menuPos.placement === 'top' ? 4 : -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: menuPos.placement === 'top' ? 4 : -4, scale: 0.98 }}
                transition={{ duration: 0.14, ease: EASE_OUT }}
                style={{
                  position: 'fixed',
                  top: menuPos.placement === 'top' ? undefined : menuPos.top,
                  bottom: menuPos.placement === 'top' ? window.innerHeight - menuPos.top : undefined,
                  left: menuPos.left,
                  width: menuPos.width,
                  zIndex: menuPos.zIndex,
                }}
                className="rounded-md border border-border bg-surface shadow-lg overflow-hidden py-1"
              >
                <ul
                  style={{ maxHeight: menuPos.maxHeight }}
                  className="overflow-y-auto sidebar-scroll divide-y divide-border/30"
                >
                  {normalizedOptions.length === 0 ? (
                    <li className="px-3 py-2 text-xs text-muted text-center">No options</li>
                  ) : (
                    normalizedOptions.map((opt, idx) => {
                      const isSelected = idx === selectedIdx;
                      const isHighlighted = idx === highlightedIdx;
                      return (
                        <li key={`${String(opt.value)}-${idx}`}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            disabled={opt.disabled}
                            onMouseEnter={() => setHighlightedIdx(idx)}
                            onClick={() => commitValue(opt)}
                            className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                              isSelected
                                ? 'bg-[#303B2E]/10 text-[#303B2E] dark:bg-[#46563D]/40 dark:text-[#FFAD5A] font-semibold'
                                : isHighlighted
                                ? 'bg-surface-alt text-main'
                                : opt.isPlaceholder
                                ? 'text-muted hover:bg-surface-alt'
                                : 'text-main hover:bg-surface-alt'
                            }`}
                          >
                            <span className="truncate">{opt.label}</span>
                            {isSelected && (
                              <LuCheck
                                className="h-3.5 w-3.5 shrink-0 text-[#303B2E] dark:text-[#FFAD5A]"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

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

export default Select;
