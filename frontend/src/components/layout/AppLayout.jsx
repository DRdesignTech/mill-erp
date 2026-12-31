import { useState, useEffect, Suspense } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useSelector, useDispatch } from 'react-redux';
import { motion } from 'framer-motion';
import Sidebar from '@/components/layout/Sidebar';
import Topbar from '@/components/layout/Topbar';
import Breadcrumbs from '@/components/layout/Breadcrumbs';
import Toast from '@/components/ui/Toast';
import ShortcutsModal from '@/components/shared/ShortcutsModal';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { useGlobalShortcuts } from '@/hooks/useGlobalShortcuts';
import { EASE_OUT } from '@/utils/motionConfig';
import { dismissToast } from '@/store/actions';

export default function AppLayout() {
  const dispatch = useDispatch();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [toastPaused, setToastPaused] = useState(false);
  const toasts = useSelector((state) => state.admin.toasts);

  useGlobalShortcuts({ onOpenShortcutsModal: () => setShortcutsOpen(true) });

  useEffect(() => {
    if (!toasts.length || toastPaused) return;
    const timer = setTimeout(() => {
      dispatch(dismissToast(toasts[0].id));
    }, 3500);
    return () => clearTimeout(timer);
  }, [toasts, toastPaused, dispatch]);

  return (
    <div className="min-h-screen flex bg-page text-main">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((c) => !c)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar
          onOpenMobileMenu={() => setMobileOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
        />
        <main className="flex-1 px-2.5 py-3 sm:px-3.5 sm:py-4 w-full min-w-0">
          <Breadcrumbs />
          <Suspense fallback={<PageSkeleton />}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: EASE_OUT }}
            >
              <Outlet />
            </motion.div>
          </Suspense>
        </main>
      </div>
      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <Toast
        toasts={toasts}
        onDismiss={(id) => dispatch(dismissToast(id))}
        onMouseEnter={() => setToastPaused(true)}
        onMouseLeave={() => setToastPaused(false)}
      />
    </div>
  );
}
