import { useEffect, useMemo, useRef } from 'react';
import { motion, animate } from 'framer-motion';
import { EASE_OUT } from '@/utils/motionConfig';

const STAGGER_CONTAINER = {
  hidden: {},
  show: {
    transition: {
      staggerChildren: 0.055,
      delayChildren: 0.02,
    },
  },
};

const STAGGER_ITEM = {
  hidden: { opacity: 0, y: 12, scale: 0.985 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.32, ease: EASE_OUT },
  },
};

/** Staggered container for dashboard grids and card sections. */
export function StaggerGrid({ children, className = '', ...props }) {
  return (
    <motion.div
      variants={STAGGER_CONTAINER}
      initial="hidden"
      animate="show"
      className={className}
      {...props}
    >
      {children}
    </motion.div>
  );
}

/** Staggered child item inside StaggerGrid. */
export function StaggerItem({ children, className = '', ...props }) {
  return (
    <motion.div variants={STAGGER_ITEM} className={className} {...props}>
      {children}
    </motion.div>
  );
}

/** Smoothly counts up numeric KPI values without triggering React re-renders per frame. */
export function AnimatedNumber({ value }) {
  const spanRef = useRef(null);
  const parsed = useMemo(() => parseAnimatableValue(value), [value]);

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return undefined;

    if (!parsed) {
      el.textContent = value ?? '';
      return undefined;
    }

    const controls = animate(0, parsed.target, {
      duration: 0.72,
      ease: EASE_OUT,
      onUpdate: (latest) => {
        const rounded = Number(latest.toFixed(parsed.decimals));
        const formatted = parsed.hasComma
          ? rounded.toLocaleString('en-IN', {
              minimumFractionDigits: parsed.decimals,
              maximumFractionDigits: parsed.decimals,
            })
          : rounded.toFixed(parsed.decimals);
        el.textContent = `${parsed.prefix}${formatted}${parsed.suffix}`;
      },
      onComplete: () => {
        el.textContent = String(value);
      },
    });

    return () => controls.stop();
  }, [value, parsed]);

  return <span ref={spanRef}>{value}</span>;
}

function parseAnimatableValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const decimals = Number.isInteger(value) ? 0 : (String(value).split('.')[1]?.length || 0);
    return { prefix: '', target: value, decimals, hasComma: false, suffix: '' };
  }
  if (typeof value !== 'string') return null;

  // Skip compound strings like "5 / 8" that contain multiple separate numbers
  const matches = value.match(/-?[\d,]+(?:\.\d+)?/g);
  if (!matches || matches.length !== 1) return null;

  const numStr = matches[0];
  const idx = value.indexOf(numStr);
  const clean = numStr.replace(/,/g, '');
  const target = Number(clean);
  if (!Number.isFinite(target)) return null;

  const decimals = clean.includes('.') ? clean.split('.')[1].length : 0;
  return {
    prefix: value.slice(0, idx),
    target,
    decimals,
    hasComma: numStr.includes(','),
    suffix: value.slice(idx + numStr.length),
  };
}
