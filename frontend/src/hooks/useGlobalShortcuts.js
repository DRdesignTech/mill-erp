import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useDispatch } from 'react-redux';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';

function isTypingTarget(el) {
  if (!el) return false;
  const tag = String(el.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (el.isContentEditable) return true;
  return false;
}

function hasOpenModal() {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

function focusGlobalSearch() {
  const el = document.querySelector('input[aria-label="Global search"]');
  if (el) {
    el.focus();
    el.select?.();
  }
}

function focusTransactionDate() {
  const dateInput = document.querySelector('main input[type="date"]:not([disabled])');
  if (dateInput) {
    dateInput.focus();
    dateInput.showPicker?.();
    return true;
  }
  return false;
}

function triggerFormSave() {
  const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
  const scope = dialog || document.querySelector('main');
  if (!scope) return false;
  const submitBtn = scope.querySelector('form button[type="submit"]:not([disabled])');
  if (submitBtn) {
    submitBtn.click();
    return true;
  }
  return false;
}

function isVisibleButton(btn) {
  if (!btn || btn.disabled) return false;
  const style = window.getComputedStyle(btn);
  return style.display !== 'none' && style.visibility !== 'hidden' && btn.offsetParent !== null;
}

function clickMainButton(regex, { excludeInModal = false } = {}) {
  const scope = excludeInModal
    ? document.querySelector('main')
    : document.querySelector('[role="dialog"][aria-modal="true"]') || document.querySelector('main');
  if (!scope) return false;
  const btn = Array.from(scope.querySelectorAll('button')).find(
    (b) => isVisibleButton(b) && regex.test((b.textContent || '').trim())
  );
  if (btn) {
    btn.click();
    return true;
  }
  return false;
}

function focusPageFilter() {
  const scope = document.querySelector('main');
  const localInput = scope?.querySelector(
    'input[type="search"]:not([disabled]), input[placeholder*="search" i]:not([disabled]), input[placeholder*="filter" i]:not([disabled])'
  );
  if (localInput) {
    localInput.focus();
    localInput.select?.();
    return true;
  }
  focusGlobalSearch();
  return true;
}

function insertRupeeSymbol(el) {
  if (!el) return false;
  const tag = String(el.tagName || '').toLowerCase();
  if ((tag !== 'input' && tag !== 'textarea') || el.disabled || el.readOnly) return false;
  const type = String(el.type || '').toLowerCase();
  if (tag === 'input' && !['text', 'search', ''].includes(type)) return false;
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const proto = tag === 'textarea' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  const nextValue = `${el.value.slice(0, start)}₹${el.value.slice(end)}`;
  if (setter) {
    setter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.setSelectionRange?.(start + 1, start + 1);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

function triggerQuickAdd() {
  // Look for a "+ New" quick-add button inside an open PartySelect / ProductSelect dropdown,
  // or the nearest visible Quick Create button in the Topbar.
  const openBtn = document.querySelector('[role="listbox"] button, main button[data-quick-add="true"]');
  if (openBtn) {
    openBtn.click();
    return true;
  }
  const topbarCreate = Array.from(document.querySelectorAll('header button')).find((b) =>
    /quick create/i.test(b.textContent || '')
  );
  if (topbarCreate) {
    topbarCreate.click();
    return true;
  }
  return false;
}

export function useGlobalShortcuts({ onOpenShortcutsModal }) {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { can, canAny } = usePermission();

  useEffect(() => {
    const safeNavigate = (to, { perm, permsAny } = {}) => {
      if (perm && !can(perm)) {
        dispatch(pushToast({ type: 'warning', title: 'Access Restricted', message: 'You do not have permission for that section.' }));
        return;
      }
      if (permsAny && !canAny(permsAny)) {
        dispatch(pushToast({ type: 'warning', title: 'Access Restricted', message: 'You do not have permission for that section.' }));
        return;
      }
      navigate(to);
    };

    const handleKeyDown = (e) => {
      const key = e.key;
      const lower = key.toLowerCase();
      const typing = isTypingTarget(e.target);

      // F1 -> User Manual & Guide
      if (key === 'F1') {
        e.preventDefault();
        window.open('/guide', '_blank', 'noopener,noreferrer');
        return;
      }

      // F2 -> Focus Transaction Date
      if (key === 'F2' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (!focusTransactionDate()) {
          dispatch(pushToast({ type: 'info', message: 'No date field on this screen.' }));
        }
        return;
      }

      // F4 -> Contra / Bank Transfers
      if (key === 'F4' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        safeNavigate('/accounting/vouchers', { perm: 'accounting.view' });
        return;
      }

      // F6 -> New Customer Receipt
      if (key === 'F6' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        safeNavigate('/receipts/new', { perm: 'receipts.create' });
        return;
      }

      // F7 -> Journal Entries
      if (key === 'F7' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        safeNavigate('/accounting/vouchers', { perm: 'accounting.view' });
        return;
      }

      // F8 -> New Sales Invoice
      if (key === 'F8' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        safeNavigate('/sales/invoices/new', { perm: 'sales.create' });
        return;
      }

      // F9 -> New Purchase Entry
      if (key === 'F9' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        safeNavigate('/purchases/new', { perm: 'purchases.create' });
        return;
      }

      // F10 -> All Vouchers / Shortcuts & Go To Modal
      if (key === 'F10' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        onOpenShortcutsModal?.();
        return;
      }

      // Alt + Shift combinations (Masters & Mill ERP Quick Jump)
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const shiftRoutes = {
          d: { to: '/dashboard' },
          c: { to: '/customers/new', perm: 'customers.create' },
          v: { to: '/vendors/new', perm: 'vendors.create' },
          t: { to: '/transporters', perm: 'vendors.view' },
          p: { to: '/pickups', perm: 'pickups.view' },
          m: { to: '/purchase-imports/new', perm: 'imports.create' },
          a: {
            to: '/approvals',
            permsAny: [
              'purchases.approve',
              'purchases.return.approve',
              'imports.purchases.approve',
              'receipts.approve',
              'payments.approve',
            ],
          },
          g: { to: '/inventory/warehouses', perm: 'inventory.edit' },
          b: { to: '/bank/statements', perm: 'bank.view' },
          e: { to: '/expenses', perm: 'expenses.view' },
          r: { to: '/reports', perm: 'reports.view' },
          l: { to: '/accounting/ledgers', perm: 'accounting.view' },
          o: { to: '/accounting/books', perm: 'accounting.view' },
          f: { to: '/accounting/statements', perm: 'accounting.view' },
          n: { to: '/notifications' },
          u: { to: '/admin/users', perm: 'admin.users' },
          j: { to: '/admin/activity', perm: 'admin.activity' },
        };
        const target = shiftRoutes[lower];
        if (target) {
          e.preventDefault();
          safeNavigate(target.to, { perm: target.perm, permsAny: target.permsAny });
          return;
        }
      }

      // Ctrl + Alt + N -> Notifications
      if (e.ctrlKey && e.altKey && !e.metaKey && lower === 'n') {
        e.preventDefault();
        safeNavigate('/notifications');
        return;
      }

      // Ctrl + F7 -> Physical Stock / Adjustments
      if ((e.ctrlKey || e.metaKey) && !e.altKey && key === 'F7') {
        e.preventDefault();
        safeNavigate('/inventory/transfers', { permsAny: ['inventory.edit', 'inventory.transfer'] });
        return;
      }

      // Ctrl + 4 -> Insert ₹ symbol in active text input
      if ((e.ctrlKey || e.metaKey) && !e.altKey && key === '4') {
        if (insertRupeeSymbol(e.target)) {
          e.preventDefault();
        }
        return;
      }

      // Ctrl/Cmd + E -> Export current report / table
      if ((e.ctrlKey || e.metaKey) && !e.altKey && lower === 'e') {
        if (clickMainButton(/^(export|excel|download\s+excel|download\s+pdf|pdf)$/i)) {
          e.preventDefault();
        } else {
          e.preventDefault();
          dispatch(pushToast({ type: 'info', message: 'No export action available on this screen.' }));
        }
        return;
      }

      // Alt combinations (browser-safe TallyPrime equivalents)
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (key === 'F5') {
          e.preventDefault();
          safeNavigate('/purchase-returns/new', { permsAny: ['purchases.return.create', 'purchases.edit'] });
          return;
        }
        if (key === 'F6') {
          e.preventDefault();
          safeNavigate('/sales/returns/new', { perm: 'sales.notes' });
          return;
        }
        if (key === 'F7') {
          e.preventDefault();
          safeNavigate('/inventory/transfers', { permsAny: ['inventory.edit', 'inventory.transfer'] });
          return;
        }
        if (key === 'F8') {
          e.preventDefault();
          safeNavigate('/inventory/movements', { perm: 'inventory.edit' });
          return;
        }
        if (key === 'F9') {
          e.preventDefault();
          safeNavigate('/pickups', { perm: 'pickups.view' });
          return;
        }
        if (key === 'F11' || lower === 'k') {
          e.preventDefault();
          safeNavigate('/admin/settings', { perm: 'admin.settings' });
          return;
        }
        if (key === '5') {
          e.preventDefault();
          safeNavigate('/payments', { perm: 'payments.view' });
          return;
        }
        if (key === '2') {
          e.preventDefault();
          if (!clickMainButton(/^(duplicate|clone|copy)$/i, { excludeInModal: true })) {
            dispatch(pushToast({ type: 'info', message: 'No duplicate action on this screen.' }));
          }
          return;
        }
        if (lower === 'a') {
          e.preventDefault();
          if (!clickMainButton(/^\+?\s*(new|add|create|record)\b/i, { excludeInModal: true })) {
            dispatch(pushToast({ type: 'info', message: 'No add/new action on this screen.' }));
          }
          return;
        }
        if (lower === 'x') {
          e.preventDefault();
          if (hasOpenModal()) return;
          if (!clickMainButton(/\bcancel\b/i, { excludeInModal: true })) {
            dispatch(pushToast({ type: 'info', message: 'No cancel action on this screen.' }));
          }
          return;
        }
        if (lower === 'o') {
          e.preventDefault();
          safeNavigate('/purchase-imports/new', { perm: 'imports.create' });
          return;
        }
        if (lower === 'e') {
          e.preventDefault();
          if (!clickMainButton(/^(export|excel|download\s+excel|download\s+pdf|pdf)$/i)) {
            dispatch(pushToast({ type: 'info', message: 'No export action available on this screen.' }));
          }
          return;
        }
        if (lower === 'p') {
          e.preventDefault();
          window.print();
          return;
        }
        if (lower === 'f') {
          e.preventDefault();
          focusPageFilter();
          return;
        }
        if (lower === 'q') {
          e.preventDefault();
          if (window.history.length > 1) navigate(-1);
          return;
        }
        if (lower === 'd') {
          e.preventDefault();
          safeNavigate('/dashboard');
          return;
        }
        if (lower === 'g') {
          e.preventDefault();
          focusGlobalSearch();
          return;
        }
        if (lower === 'c') {
          e.preventDefault();
          triggerQuickAdd();
          return;
        }
        if (lower === 's') {
          e.preventDefault();
          safeNavigate('/inventory/stock', { perm: 'inventory.view' });
          return;
        }
        if (lower === 'v') {
          e.preventDefault();
          safeNavigate('/production', { perm: 'production.view' });
          return;
        }
        if (lower === 'h') {
          e.preventDefault();
          onOpenShortcutsModal?.();
          return;
        }
      }

      // Ctrl/Cmd + S -> Save active form
      if ((e.ctrlKey || e.metaKey) && lower === 's' && !e.altKey) {
        if (triggerFormSave()) {
          e.preventDefault();
        }
        return;
      }

      // Ctrl/Cmd + A outside text inputs -> TallyPrime Accept/Save
      if ((e.ctrlKey || e.metaKey) && lower === 'a' && !e.altKey && !typing) {
        if (triggerFormSave()) {
          e.preventDefault();
        }
        return;
      }

      // Shift + ? -> Shortcuts Cheat Sheet (when not typing)
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && key === '?') {
        e.preventDefault();
        onOpenShortcutsModal?.();
        return;
      }

      // Esc -> blur input if typing; otherwise if no modal is open, go back
      if (key === 'Escape' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (hasOpenModal()) return; // Modals handle their own Esc close
        if (typing) {
          e.target.blur?.();
          return;
        }
        if (window.history.length > 1) {
          navigate(-1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [navigate, dispatch, can, canAny, onOpenShortcutsModal]);
}
