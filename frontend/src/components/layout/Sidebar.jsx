import { useMemo, useState, useEffect, useRef } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { NavLink, useLocation } from 'react-router';
import { motion, AnimatePresence } from 'framer-motion';
import { LuChevronLeft, LuChevronDown, LuWheat } from 'react-icons/lu';
import { NAV_GROUPS } from '@/components/layout/navConfig';
import { fetchCompanySettingsThunk } from '@/store/slices/adminSlice';
import { usePermission } from '@/hooks/usePermission';
import { EASE_OUT, SPRING_SNAPPY } from '@/utils/motionConfig';

const SIDEBAR_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SIDEBAR_DURATION = '320ms';

function isNavItemActive(to, pathname) {
  if (to === '/purchase-imports') {
    return (
      pathname === '/purchase-imports' ||
      (pathname.startsWith('/purchase-imports/') &&
        !pathname.startsWith('/purchase-imports/new') &&
        !pathname.startsWith('/purchase-imports/templates'))
    );
  }
  if (to === '/bank/statements') {
    return pathname.startsWith('/bank/statements') || pathname.startsWith('/bank/reconcile');
  }
  if (to === '/inventory/transfers') {
    return (
      pathname.startsWith('/inventory/transfers') ||
      pathname.startsWith('/inventory/adjustments') ||
      pathname.startsWith('/inventory/opening')
    );
  }
  if (to === '/sales/returns') {
    return pathname.startsWith('/sales/returns') || pathname.startsWith('/sales/notes');
  }
  return pathname === to || pathname.startsWith(`${to}/`);
}

export default function Sidebar({ collapsed, onToggleCollapse, mobileOpen, onCloseMobile }) {
  const dispatch = useDispatch();
  const { can, canAny, isOwner } = usePermission();
  const { pathname } = useLocation();
  const companySettings = useSelector((state) => state.admin?.companySettings);
  const superAdminOnlyMode = Boolean(companySettings?.operations?.superAdminOnlyMode);
  const desktopNavRef = useRef(null);
  const [closedGroups, setClosedGroups] = useState({});

  useEffect(() => {
    if (!companySettings && (isOwner || can('admin.settings'))) {
      dispatch(fetchCompanySettingsThunk());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, isOwner]);

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((g) => ({
        ...g,
        items: g.items.filter((item) => {
          if (superAdminOnlyMode && item.to === '/approvals') return false;
          if (item.perm) return can(item.perm);
          if (item.permsAny) return canAny(item.permsAny);
          return true;
        }),
      })).filter((g) => g.items.length > 0),
    [can, canAny, superAdminOnlyMode]
  );

  // Ensure the group containing the active route stays open
  useEffect(() => {
    const activeGroup = visibleGroups.find((g) =>
      g.items.some((item) => isNavItemActive(item.to, pathname))
    );
    if (activeGroup) {
      setClosedGroups((prev) => {
        if (!prev[activeGroup.label]) return prev;
        const next = { ...prev };
        delete next[activeGroup.label];
        return next;
      });
    }
  }, [pathname, visibleGroups]);

  // Auto-scroll the active nav item into view on refresh or route change
  useEffect(() => {
    const timer = setTimeout(() => {
      const el = desktopNavRef.current?.querySelector('[aria-current="page"]');
      if (el) {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [pathname]);

  const toggleGroup = (label) => {
    setClosedGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  };

  const navBody = (isMobile) => {
    const isCollapsed = collapsed && !isMobile;

    const sharedTiming = {
      transitionDuration: SIDEBAR_DURATION,
      transitionTimingFunction: SIDEBAR_EASE,
    };

    const labelTransitionStyle = {
      transitionProperty: 'opacity, transform',
      transitionDuration: isCollapsed ? '140ms' : '240ms',
      transitionDelay: isCollapsed ? '0ms' : '80ms',
      transitionTimingFunction: SIDEBAR_EASE,
    };

    const brandTransitionStyle = {
      transitionProperty: 'opacity, transform',
      transitionDuration: isCollapsed ? '120ms' : '240ms',
      transitionDelay: isCollapsed ? '0ms' : '80ms',
      transitionTimingFunction: SIDEBAR_EASE,
    };

    const groupTitleTransitionStyle = {
      transitionProperty: 'opacity, height, margin-bottom',
      ...sharedTiming,
    };

    return (
      <div className={`flex h-full flex-col ${isMobile ? '' : 'px-1'}`}>
        {/* Top Brand + Collapse/Expand Toggle */}
        <div
          style={{
            height: isCollapsed ? 70 : 40,
            transitionProperty: 'height',
            ...sharedTiming,
          }}
          className="relative shrink-0 mb-2.5 overflow-hidden"
        >
          <div
            style={{
              transform: `translate3d(${isCollapsed ? 10 : isMobile ? 4 : 0}px, 2px, 0)`,
              transitionProperty: 'transform',
              ...sharedTiming,
            }}
            className="absolute left-0 top-0 z-10 h-9 w-9 rounded-full bg-[#303B2E] text-[#F3F0E6] flex items-center justify-center"
          >
            <LuWheat className="h-5 w-5" aria-hidden="true" />
          </div>

          <div
            style={brandTransitionStyle}
            aria-hidden={isCollapsed}
            className={`absolute ${
              isMobile ? 'left-[50px] w-[170px]' : 'left-[46px] w-[138px]'
            } top-[2px] overflow-hidden whitespace-nowrap pointer-events-none ${
              isCollapsed ? 'opacity-0 -translate-x-1.5' : 'opacity-100 translate-x-0'
            }`}
          >
            <p className="font-heading-strict text-sm font-bold text-main truncate">Julfkar Mill ERP</p>
            <p className="text-[10px] text-muted truncate">Rice &amp; Pulses FY 26-27</p>
          </div>

          {!isMobile && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              style={{
                transform: `translate3d(${isCollapsed ? 10 : 192}px, ${isCollapsed ? 44 : 6}px, 0)`,
                width: isCollapsed ? 36 : 28,
                height: isCollapsed ? 24 : 28,
                transitionProperty: 'transform, width, height, color, background-color',
                ...sharedTiming,
              }}
              className="absolute left-0 top-0 rounded-full border border-[rgba(243,240,230,0.12)] bg-[#303B2E] text-[#F3F0E6] hover:text-[#FFAD5A] hover:bg-[#3B4937] cursor-pointer flex items-center justify-center"
            >
              <span
                style={{
                  transform: `rotate(${collapsed ? 180 : 0}deg)`,
                  transitionProperty: 'transform',
                  ...sharedTiming,
                }}
                className="block"
              >
                <LuChevronLeft className="h-3.5 w-3.5" />
              </span>
            </button>
          )}
        </div>

        {/* Deep Olive Green Navigation Rail / Card */}
        <div
          className="relative w-full flex-1 min-h-0 rounded-[14px] overflow-hidden border border-[rgba(243,240,230,0.12)] bg-[#303B2E] text-[#F3F0E6] shadow-sm flex flex-col py-2.5"
        >
          <nav
            ref={isMobile ? undefined : desktopNavRef}
            aria-label="Primary navigation"
            className="sidebar-scroll relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-2"
          >
            {visibleGroups.map((group, groupIdx) => {
              const isGroupOpen = isCollapsed || !closedGroups[group.label];
              return (
              <div
                key={group.label}
                style={{
                  transitionProperty: 'margin-top',
                  ...sharedTiming,
                }}
                className={groupIdx > 0 ? (isCollapsed ? 'mt-1' : 'mt-2.5') : ''}
              >
                <button
                  type="button"
                  onClick={() => !isCollapsed && toggleGroup(group.label)}
                  aria-expanded={isGroupOpen}
                  style={groupTitleTransitionStyle}
                  className={`flex w-full items-center justify-between overflow-hidden whitespace-nowrap px-2.5 text-[10px] font-bold uppercase tracking-wider text-[#F3F0E6]/60 hover:text-[#F3F0E6] cursor-pointer transition-colors ${
                    isCollapsed ? 'opacity-0 h-0 mb-0 pointer-events-none' : 'opacity-100 h-[20px] mb-1'
                  }`}
                >
                  <span className="truncate">{group.label}</span>
                  <LuChevronDown
                    className={`h-3 w-3 shrink-0 transition-transform duration-200 ${
                      isGroupOpen ? 'rotate-0' : '-rotate-90'
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {isGroupOpen && (
                <ul className="space-y-1">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = isNavItemActive(item.to, pathname);
                    return (
                      <li key={item.to}>
                        <NavLink
                          to={item.to}
                          onClick={() => isMobile && onCloseMobile?.()}
                          title={isCollapsed ? item.label : undefined}
                          aria-current={active ? 'page' : undefined}
                          className={`relative flex h-10 w-full items-center overflow-hidden px-[11px] font-heading-strict text-[13px] rounded-lg transition-colors duration-200 ${
                            active
                              ? 'text-[#FFAD5A] font-bold'
                              : 'text-[#F3F0E6] hover:text-[#F3F0E6] hover:bg-[#3B4937] font-normal'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId={isMobile ? 'sidebar-pill-mobile' : 'sidebar-pill-desktop'}
                              transition={SPRING_SNAPPY}
                              className="absolute inset-0 bg-[#46563D] border border-[rgba(243,240,230,0.12)]"
                              style={{ borderRadius: 8 }}
                              aria-hidden="true"
                            />
                          )}
                          <Icon className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
                          <span
                            aria-hidden={isCollapsed}
                            style={labelTransitionStyle}
                            className={`relative z-10 ml-2.5 min-w-0 flex-1 whitespace-nowrap truncate pointer-events-none ${
                              isCollapsed ? 'opacity-0 -translate-x-2' : 'opacity-100 translate-x-0'
                            }`}
                          >
                            {item.label}
                          </span>
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
                )}
              </div>
              );
            })}
          </nav>
        </div>
      </div>
    );
  };

  return (
    <>
      <aside
        style={{
          width: collapsed ? 64 : 228,
          transitionProperty: 'width',
          transitionDuration: SIDEBAR_DURATION,
          transitionTimingFunction: SIDEBAR_EASE,
        }}
        className="no-print hidden lg:block sticky top-3 h-[calc(100vh-16px)] shrink-0 ml-2 mt-3 mb-1"
      >
        {navBody(false)}
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.28, ease: EASE_OUT }}
              className="relative z-10 w-64 max-w-[85vw] h-full shadow-xl bg-page p-3 will-change-transform"
            >
              {navBody(true)}
            </motion.div>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="flex-1 bg-abyss/60"
              onClick={onCloseMobile}
            />
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
