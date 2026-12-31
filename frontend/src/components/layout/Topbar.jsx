import { useState, useMemo, useRef, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { useNavigate, Link } from 'react-router';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LuMenu,
  LuSearch,
  LuPlus,
  LuBell,
  LuSun,
  LuMoon,
  LuUser,
  LuLogOut,
  LuBookOpen,
  LuKeyboard,
} from 'react-icons/lu';
import { toggleTheme, logoutUser, selectTheme, selectCurrentRoleObj } from '@/store/slices/authSlice';
import { usePermission } from '@/hooks/usePermission';
import { getStoredSession } from '@/services/apiClient';
import { EASE_OUT } from '@/utils/motionConfig';

const DROPDOWN_MOTION = {
  initial: { opacity: 0, y: 6, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 4, scale: 0.97 },
  transition: { duration: 0.16, ease: EASE_OUT },
};

export default function Topbar({ onOpenMobileMenu, onOpenShortcuts }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();
  const user = useSelector((state) => state.auth.currentUser);
  const roleObj = useSelector(selectCurrentRoleObj);
  const theme = useSelector(selectTheme);
  const notifications = useSelector((state) => state.admin.notifications);
  const purchases = useSelector((state) => state.purchases.purchases);
  const invoices = useSelector((state) => state.salesFinance.invoices);
  const vendors = useSelector((state) => Object.values(state.masters.vendors.entities));
  const customers = useSelector((state) => Object.values(state.masters.customers.entities));

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);

  const searchRef = useRef(null);
  const searchInputRef = useRef(null);
  const createRef = useRef(null);
  const userRef = useRef(null);

  useEffect(() => {
    const closeAll = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) setSearchOpen(false);
      if (createRef.current && !createRef.current.contains(e.target)) setCreateOpen(false);
      if (userRef.current && !userRef.current.contains(e.target)) setUserOpen(false);
    };
    const onShortcut = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchOpen(true);
      }
    };
    document.addEventListener('mousedown', closeAll);
    window.addEventListener('keydown', onShortcut);
    return () => {
      document.removeEventListener('mousedown', closeAll);
      window.removeEventListener('keydown', onShortcut);
    };
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined;
    const channel = new BroadcastChannel('mill-erp-auth-sync');
    channel.onmessage = (event) => {
      if (event.data?.type !== 'MILL_ERP_REQUEST_SESSION') return;
      const session = getStoredSession();
      if (session?.accessToken && session?.currentUser) {
        channel.postMessage({ type: 'MILL_ERP_SESSION_DATA', session });
      }
    };
    return () => channel.close();
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read && (!n.roles || n.roles.includes(user?.roleCode))).length,
    [notifications, user?.roleCode]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const results = [];
    if (can('purchases.view')) {
      purchases
        .filter((p) => String(p.voucherNumber || '').toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((p) => results.push({ label: p.voucherNumber || '(Draft)', sub: `Purchase (${p.status})`, to: `/purchases/${p.id}` }));
    }
    if (can('sales.view')) {
      invoices
        .filter((i) => String(i.invoiceNumber || '').toLowerCase().includes(q))
        .slice(0, 4)
        .forEach((i) => results.push({ label: i.invoiceNumber || '(Draft)', sub: `Invoice (${i.status})`, to: `/sales/invoices/${i.id}` }));
    }
    if (can('vendors.view')) {
      vendors
        .filter((v) => String(v.name || '').toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((v) => results.push({ label: v.name, sub: 'Vendor', to: `/vendors/${v.id}` }));
    }
    if (can('customers.view')) {
      customers
        .filter((c) => String(c.name || '').toLowerCase().includes(q))
        .slice(0, 3)
        .forEach((c) => results.push({ label: c.name, sub: 'Customer', to: `/customers/${c.id}` }));
    }
    return results.slice(0, 8);
  }, [searchQuery, purchases, invoices, vendors, customers, can]);

  const quickCreates = [
    { label: 'Upload Mandi Excel', to: '/purchase-imports/new', show: can('imports.create') },
    { label: 'New Purchase Entry', to: '/purchases/new', show: can('purchases.create') },
    { label: 'New Material Pickup', to: '/pickups/new', show: can('pickups.create') },
    { label: 'New Sales Invoice', to: '/sales/invoices/new', show: can('sales.create') },
    { label: 'New Customer Receipt', to: '/receipts/new', show: can('receipts.create') },
  ].filter((x) => x.show);

  return (
    <header className="no-print sticky top-0 z-30 bg-page/85 backdrop-blur-md px-2.5 sm:px-3.5 pt-3 pb-2 flex items-center justify-between gap-2.5">
      <div className="flex items-center gap-2 flex-1 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden h-10 w-10 rounded-full border border-border/70 bg-surface shadow-xs flex items-center justify-center text-main hover:bg-surface-alt cursor-pointer shrink-0 transition-colors"
        >
          <LuMenu className="h-5 w-5" />
        </button>

        <div className="relative flex-1 max-w-md" ref={searchRef}>
          <div className="flex items-center h-10 w-full rounded-full border border-border/70 bg-surface shadow-xs pl-4 pr-1.5 transition-shadow focus-within:ring-2 focus-within:ring-accent/35 focus-within:border-accent/50">
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              placeholder="Search vouchers, parties..."
              aria-label="Global search"
              className="w-full bg-transparent text-xs sm:text-sm text-main placeholder:text-muted/70 focus:outline-none"
            />
            <span className="hidden sm:inline-flex items-center rounded-md border border-border/70 bg-surface-alt/70 px-1.5 py-0.5 text-[10px] text-muted font-medium mr-1.5 shrink-0 select-none">
              ⌘K
            </span>
            <button
              type="button"
              onClick={() => searchInputRef.current?.focus()}
              aria-label="Focus search"
              className="h-7 w-7 rounded-full bg-[#303B2E] text-[#F3F0E6] flex items-center justify-center shrink-0 cursor-pointer hover:bg-[#3B4937] transition-colors"
            >
              <LuSearch className="h-3.5 w-3.5" />
            </button>
          </div>

          <AnimatePresence>
            {searchOpen && searchQuery.trim().length >= 2 && (
              <motion.div
                {...DROPDOWN_MOTION}
                className="absolute left-0 right-0 top-full mt-1.5 rounded-2xl border border-border bg-surface shadow-lg z-40 overflow-hidden"
              >
                {searchResults.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-muted">No matching records</p>
                ) : (
                  <ul className="divide-y divide-border/60">
                    {searchResults.map((res) => (
                      <li key={res.to}>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            setSearchQuery('');
                            navigate(res.to);
                          }}
                          className="w-full px-4 py-2.5 text-left hover:bg-surface-alt flex items-center justify-between gap-2 cursor-pointer transition-colors"
                        >
                          <span className="text-xs font-bold text-main truncate">{res.label}</span>
                          <span className="text-[11px] text-muted shrink-0">{res.sub}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {quickCreates.length > 0 && (
          <div className="relative" ref={createRef}>
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.97 }}
              transition={{ duration: 0.12 }}
              onClick={() => setCreateOpen((o) => !o)}
              className="h-10 px-3 sm:px-3.5 rounded-full bg-[#303B2E] text-[#F3F0E6] font-heading-strict text-xs font-bold inline-flex items-center gap-1.5 shadow-xs hover:bg-[#3B4937] transition-colors cursor-pointer"
            >
              <LuPlus className="h-4 w-4" />
              <span className="hidden sm:inline">Quick Create</span>
            </motion.button>
            <AnimatePresence>
              {createOpen && (
                <motion.div
                  {...DROPDOWN_MOTION}
                  className="absolute right-0 top-full mt-1.5 w-52 rounded-2xl border border-border bg-surface shadow-lg py-1.5 z-40 overflow-hidden"
                >
                  {quickCreates.map((item) => (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => {
                        setCreateOpen(false);
                        navigate(item.to);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs text-main hover:bg-surface-alt cursor-pointer block transition-colors"
                    >
                      {item.label}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        <Link
          to="/notifications"
          aria-label="Notifications"
          title="Notifications"
          className="relative h-10 w-10 rounded-full border border-border/70 bg-surface shadow-xs flex items-center justify-center text-main hover:bg-surface-alt transition-colors"
        >
          <LuBell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] rounded-full bg-[#303B2E] text-[#F3F0E6] text-[10px] font-bold flex items-center justify-center px-1 tabular-nums-slashed shadow-xs">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </Link>

        <button
          type="button"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard Shortcuts (F10 / Shift+?)"
          className="hidden sm:flex h-10 w-10 rounded-full border border-border/70 bg-surface shadow-xs items-center justify-center text-main hover:bg-surface-alt cursor-pointer transition-colors"
        >
          <LuKeyboard className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => dispatch(toggleTheme())}
          aria-label="Toggle light or dark theme"
          className="h-10 w-10 rounded-full border border-border/70 bg-surface shadow-xs flex items-center justify-center text-main hover:bg-surface-alt cursor-pointer transition-colors"
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <LuSun className="h-4 w-4" /> : <LuMoon className="h-4 w-4" />}
        </button>

        <div className="relative" ref={userRef}>
          <button
            type="button"
            onClick={() => setUserOpen((o) => !o)}
            className="h-10 flex items-center gap-2 rounded-full border border-border/70 bg-surface shadow-xs pl-1.5 pr-2 md:pr-3.5 hover:bg-surface-alt/80 cursor-pointer transition-colors"
          >
            <div className="h-7 w-7 rounded-full bg-[#303B2E] text-[#F3F0E6] text-xs font-bold flex items-center justify-center shrink-0">
              {user?.roleCode || 'U'}
            </div>
            <div className="hidden md:block text-left leading-tight">
              <p className="text-xs font-bold text-main max-w-[120px] truncate">{user?.name}</p>
              <p className="text-[10px] text-muted">{roleObj?.name}</p>
            </div>
          </button>

          <AnimatePresence>
            {userOpen && (
              <motion.div
                {...DROPDOWN_MOTION}
                className="absolute right-0 top-full mt-1.5 w-64 rounded-2xl border border-border bg-surface shadow-lg py-1.5 z-40 overflow-hidden"
              >
                <div className="px-3.5 py-2 border-b border-border">
                  <p className="text-xs font-bold text-main truncate">{user?.name}</p>
                  <p className="text-[11px] text-muted truncate">{user?.email} ({user?.roleCode})</p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setUserOpen(false);
                    navigate('/profile');
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-main hover:bg-surface-alt flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <LuUser className="h-3.5 w-3.5" /> Profile &amp; Password
                </button>

                <a
                  href="/guide"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setUserOpen(false)}
                  className="w-full px-3.5 py-2 text-left text-xs text-main hover:bg-surface-alt flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <LuBookOpen className="h-3.5 w-3.5 text-accent" /> User Guide &amp; Manual
                </a>

                <div className="border-t border-border my-1 pt-1">
                  {/* <button
                    type="button"
                    onClick={() => {
                      setUserOpen(false);
                      dispatch(expireSession());
                      navigate('/session-expired');
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-muted hover:bg-surface-alt flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <LuClock className="h-3.5 w-3.5" /> Simulate Session Expired
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserOpen(false);
                      resetAllDemoData(dispatch);
                      navigate('/login');
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-warning hover:bg-surface-alt flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <LuRotateCcw className="h-3.5 w-3.5" /> Reset Demo Data
                  </button> */}
                  <button
                    type="button"
                    onClick={async () => {
                      setUserOpen(false);
                      await dispatch(logoutUser());
                      navigate('/login');
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-danger hover:bg-surface-alt flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <LuLogOut className="h-3.5 w-3.5" /> Logout
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}
