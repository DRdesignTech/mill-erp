import { useSelector } from 'react-redux';
import { motion, useReducedMotion } from 'framer-motion';
import { LuWheat } from 'react-icons/lu';
import { selectTheme } from '@/store/slices/authSlice';

export default function AuthCardShell({ title, subtitle, children, compactHeader = false }) {
  const prefersReduced = useReducedMotion();
  const isDark = useSelector(selectTheme) === 'dark';

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0, x: 48 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{
        duration: prefersReduced ? 0.15 : 0.6,
        ease: [0.16, 1, 0.3, 1],
      }}
      className={`w-full max-w-[460px] rounded-lg border border-t-[3.5px] p-4 sm:px-6 ${
        compactHeader ? 'sm:py-3.5' : 'sm:py-5'
      } backdrop-blur-md shadow-[0_24px_60px_-14px_rgba(32,43,39,0.22)] transition-colors duration-300 ${
        isDark
          ? 'bg-[#1D251E]/95 border-[#3A483A] border-t-[#FFAD5E] text-[#F3F0E6]'
          : 'bg-[#FAF9F5]/95 border-[#D4CEBD]/90 border-t-[#303D30] text-[#202B27]'
      }`}
    >
      {title && (
        <div className={`text-center ${compactHeader ? 'mb-2' : 'mb-4'}`}>
          <h1
            className={`font-heading-strict text-xl sm:text-[25px] font-bold tracking-tight leading-tight ${
              isDark ? 'text-[#F3F0E6]' : 'text-[#303D30]'
            }`}
          >
            {title}
          </h1>
          {subtitle && (
            <p className={`text-xs mt-0.5 ${isDark ? 'text-[#B5BEB2]' : 'text-[#69716A]'}`}>
              {subtitle}
            </p>
          )}
          <div className="mt-1.5 flex items-center justify-center gap-2.5">
            <span
              className={`h-px w-14 bg-gradient-to-r from-transparent ${
                isDark ? 'to-[#3A483A]' : 'to-[#D4CEBD]'
              }`}
            />
            <LuWheat className="h-3.5 w-3.5 text-[#FFAD5E] shrink-0" aria-hidden="true" />
            <span
              className={`h-px w-14 bg-gradient-to-l from-transparent ${
                isDark ? 'to-[#3A483A]' : 'to-[#D4CEBD]'
              }`}
            />
          </div>
        </div>
      )}

      {children}
    </motion.div>
  );
}
