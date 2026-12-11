import { Suspense } from 'react';
import { Outlet } from 'react-router';
import { useSelector, useDispatch } from 'react-redux';
import { motion, useReducedMotion } from 'framer-motion';
import { LuSun, LuMoon, LuWheat } from 'react-icons/lu';
import { toggleTheme, selectTheme } from '@/store/slices/authSlice';
import loginMillBg from '@/assets/login-mill-bg.jpg';
import Skeleton from '@/components/ui/Skeleton';

export default function AuthLayout() {
  const dispatch = useDispatch();
  const prefersReduced = useReducedMotion();
  const theme = useSelector(selectTheme);
  const isDark = theme === 'dark';

  const headerPrimaryText = isDark ? 'text-[#F3F0E6]' : 'text-[#202B27]';
  const headerSubText = isDark ? 'text-[#B8C0B4]' : 'text-[#69716A]';

  return (
    <div
      className={`relative min-h-screen lg:h-screen lg:overflow-hidden w-full overflow-x-hidden flex flex-col justify-between transition-colors duration-500 ${
        isDark ? 'bg-[#141B14] text-[#F3F0E6]' : 'bg-[#EEEADD] text-[#202B27]'
      }`}
    >
      {/* Full-bleed agricultural rice & pulses mill backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <img
          src={loginMillBg}
          alt=""
          className={`h-full w-full object-cover object-bottom select-none transition-all duration-500 ${
            isDark ? 'brightness-55 saturate-90' : 'brightness-100 saturate-[1.03]'
          }`}
        />

        {/* Subtle ambient cream-gold daylight wash */}
        <div
          style={{
            background: isDark
              ? 'radial-gradient(circle at 28% 36%, rgba(255, 173, 94, 0.1) 0%, rgba(20, 27, 20, 0.45) 65%)'
              : 'radial-gradient(circle at 28% 36%, rgba(255, 224, 158, 0.14) 0%, rgba(238, 234, 221, 0.04) 55%, rgba(238, 234, 221, 0.12) 100%)',
          }}
          className="absolute inset-0"
        />
      </div>

      {/* Top Brand Header + Theme Pill Toggle */}
      <header className="relative z-20 w-full px-4 sm:px-8 pt-2.5 sm:pt-3 pb-1 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-full bg-[#303D30] text-[#FAF9F5] border border-[#FFAD5E]/35 shadow-sm flex items-center justify-center shrink-0">
            <LuWheat className="h-4 w-4 sm:h-5 sm:w-5 text-[#FAF9F5]" />
          </div>
          <div
            className={`hidden sm:block h-7 w-px transition-colors duration-500 ${
              isDark ? 'bg-[#F3F0E6]/20' : 'bg-[#D4CEBD]'
            }`}
          />
          <div className="min-w-0">
            <p className={`font-heading-strict text-sm sm:text-[15px] font-bold tracking-tight truncate transition-colors duration-500 ${headerPrimaryText}`}>
              Julfkar Rice &amp; Pulses Mill ERP
            </p>
            <p className={`text-[11px] truncate transition-colors duration-500 ${headerSubText}`}>
              Procurement, Milling, Inventory, Sales &amp; Accounting
            </p>
          </div>
        </div>

        {/* Light / Dark Mode Smooth Sliding Toggle */}
        <button
          type="button"
          role="switch"
          aria-checked={isDark}
          onClick={() => dispatch(toggleTheme())}
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          className={`relative flex items-center w-[56px] h-[30px] rounded-full p-[3px] border transition-colors duration-300 cursor-pointer shrink-0 shadow-xs ${
            isDark
              ? 'bg-[#1D251E] border-[#FFAD5E]/65'
              : 'bg-[#FAF9F5] border-[#303D30]/75'
          }`}
        >
          <motion.span
            aria-hidden="true"
            initial={false}
            animate={{ x: isDark ? 24 : 0 }}
            transition={
              prefersReduced
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 460, damping: 32, mass: 0.8 }
            }
            className={`absolute left-[3px] top-[3px] h-[22px] w-[24px] rounded-full shadow-xs transition-colors duration-300 ${
              isDark ? 'bg-[#FFAD5E]' : 'bg-[#303D30]'
            }`}
          />
          <span
            className={`relative z-10 h-[22px] w-[24px] flex items-center justify-center transition-colors duration-300 ${
              !isDark ? 'text-[#FFAD5E]' : 'text-[#C9C1B1]/75'
            }`}
          >
            <LuSun className="h-3.5 w-3.5" />
          </span>
          <span
            className={`relative z-10 h-[22px] w-[24px] flex items-center justify-center transition-colors duration-300 ${
              isDark ? 'text-[#202B27]' : 'text-[#303D30]/75'
            }`}
          >
            <LuMoon className="h-3.5 w-3.5" />
          </span>
        </button>
      </header>

      {/* Main Split Stage: Open Mill & Agricultural Backdrop on Left + Floating Auth Card on Right */}
      <main className="relative z-10 flex-1 min-h-0 w-full max-w-[1440px] mx-auto px-4 sm:px-8 lg:px-12 pb-4 sm:pb-6 lg:pb-7 pt-0 grid grid-cols-1 lg:grid-cols-12 items-center gap-4 lg:gap-6">
        <div className="hidden lg:block lg:col-span-6" aria-hidden="true" />

        <section className="lg:col-span-6 flex items-center justify-center lg:justify-end">
          <Suspense fallback={<Skeleton className="h-96 w-full max-w-[460px] rounded-2xl" />}>
            <Outlet />
          </Suspense>
        </section>
      </main>

      {/* Bottom Copyright Footer */}
      <footer className="relative z-10 px-4 sm:px-8 pb-2 pt-0.5 flex items-center justify-between text-[11px] shrink-0">
        <p
          className={`transition-colors duration-500 ${
            isDark
              ? 'text-[#E5E0D3]/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]'
              : 'text-[#202B27] font-medium drop-shadow-[0_1px_1px_rgba(255,255,255,0.45)]'
          }`}
        >
          &copy; 2026 Julfkar Rice &amp; Pulses Mill ERP. All rights reserved.
        </p>
      </footer>
    </div>
  );
}
