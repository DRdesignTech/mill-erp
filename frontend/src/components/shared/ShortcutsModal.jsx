import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { LuKeyboard, LuSearch, LuArrowRight } from 'react-icons/lu';
import { SHORTCUT_GROUPS } from '@/data/shortcuts';
import { usePermission } from '@/hooks/usePermission';
import Drawer from '@/components/ui/Drawer';

function KeyCap({ children }) {
  return (
    <kbd className="inline-flex min-w-[24px] items-center justify-center rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-bold font-mono text-main shadow-2xs">
      {children}
    </kbd>
  );
}

export default function ShortcutsModal({ open, onClose }) {
  const navigate = useNavigate();
  const { can, canAny } = usePermission();
  const [query, setQuery] = useState('');

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SHORTCUT_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (item.perm && !can(item.perm)) return false;
        if (item.permsAny && !canAny(item.permsAny)) return false;
        if (!q) return true;
        return `${item.label} ${item.keys.join(' ')} ${group.title}`
          .toLowerCase()
          .includes(q);
      }),
    })).filter((g) => g.items.length > 0);
  }, [query, can, canAny]);

  const handleSelect = (item) => {
    onClose?.();
    if (item.to) {
      navigate(item.to);
      return;
    }
    if (item.action === 'openGuide') {
      window.open('/guide', '_blank', 'noopener,noreferrer');
      return;
    }
    if (item.action === 'focusSearch') {
      setTimeout(
        () => document.querySelector('input[aria-label="Global search"]')?.focus(),
        50
      );
      return;
    }
    if (item.action === 'print') {
      setTimeout(() => window.print(), 100);
      return;
    }
    if (item.action === 'focusFilter') {
      setTimeout(() => {
        const local = document.querySelector(
          'main input[type="search"]:not([disabled]), main input[placeholder*="search" i]:not([disabled]), main input[placeholder*="filter" i]:not([disabled])'
        );
        (local || document.querySelector('input[aria-label="Global search"]'))?.focus();
      }, 50);
      return;
    }
    if (item.action === 'export') {
      setTimeout(() => {
        const btn = Array.from(document.querySelectorAll('main button')).find(
          (b) => !b.disabled && /^(export|excel|download\s+excel|download\s+pdf|pdf)$/i.test((b.textContent || '').trim())
        );
        btn?.click();
      }, 80);
      return;
    }
    if (item.action === 'addNew') {
      setTimeout(() => {
        const btn = Array.from(document.querySelectorAll('main button')).find(
          (b) => !b.disabled && /^\+?\s*(new|add|create|record)\b/i.test((b.textContent || '').trim())
        );
        btn?.click();
      }, 80);
      return;
    }
    if (item.action === 'goBack') {
      if (window.history.length > 1) navigate(-1);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Shortcuts & Go To (TallyPrime)"
      side="right"
      widthClass="w-96"
    >
      <div className="space-y-3.5">
        <p className="text-[11px] text-muted">
          Click any action below or press its shortcut key anywhere in Mill ERP.
        </p>

        <div className="relative">
          <LuSearch className="h-3.5 w-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search shortcuts (e.g. Sales, F8, Alt+5)..."
            className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-main placeholder:text-muted focus:outline-none focus:border-accent"
          />
        </div>

        <div className="space-y-3">
          {filteredGroups.map((group) => (
            <div key={group.title} className="rounded-xl border border-border bg-surface-alt/35 p-2.5 space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted px-1.5">
                {group.title}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const clickable = Boolean(
                    item.to ||
                      ['openGuide', 'focusSearch', 'focusFilter', 'print', 'export', 'addNew', 'goBack'].includes(
                        item.action
                      )
                  );
                  return (
                    <button
                      key={`${group.title}-${item.label}`}
                      type="button"
                      disabled={!clickable}
                      onClick={() => clickable && handleSelect(item)}
                      className={`group w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                        clickable ? 'hover:bg-surface cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <span className="text-main truncate flex items-center gap-1.5">
                        {item.label}
                        {clickable && (
                          <LuArrowRight className="h-3 w-3 text-muted shrink-0 opacity-0 group-hover:opacity-100" />
                        )}
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        {item.keys.map((k, idx) => (
                          <span key={k} className="inline-flex items-center gap-1">
                            {idx > 0 && <span className="text-[10px] text-muted">+</span>}
                            <KeyCap>{k}</KeyCap>
                          </span>
                        ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-lg border border-border bg-surface-alt/50 px-3 py-2 text-[11px] text-muted flex items-start gap-2">
          <LuKeyboard className="h-4 w-4 shrink-0 text-truffle mt-0.5" />
          <span>
            <strong>Browser-safe note:</strong> Browsers reserve <KeyCap>F5</KeyCap>, <KeyCap>F11</KeyCap>, and <KeyCap>Ctrl</KeyCap>+<KeyCap>A</KeyCap>. Use <KeyCap>Alt</KeyCap>+<KeyCap>5</KeyCap> for Payments, <KeyCap>Alt</KeyCap>+<KeyCap>K</KeyCap> for Settings, and <KeyCap>Ctrl</KeyCap>+<KeyCap>S</KeyCap> to save.
          </span>
        </div>
      </div>
    </Drawer>
  );
}
