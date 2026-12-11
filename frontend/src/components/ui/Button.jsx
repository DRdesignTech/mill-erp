import { forwardRef } from 'react';
import { motion } from 'framer-motion';
import { LuLoaderCircle } from 'react-icons/lu';

const VARIANTS = {
  primary: 'bg-primary text-primary-fg hover:brightness-95 border border-transparent font-bold',
  secondary: 'bg-secondary text-secondary-fg hover:opacity-90 border border-transparent font-bold',
  outline: 'bg-surface text-main border border-border hover:bg-surface-alt font-normal',
  ghost: 'bg-transparent text-main hover:bg-surface-alt border border-transparent font-normal',
  danger: 'bg-danger-soft text-danger border border-danger/30 hover:bg-danger/15 font-bold',
};

const SIZES = {
  xs: 'h-7 px-2.5 text-xs gap-1',
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-sm gap-2',
};

const Button = forwardRef(function Button(
  {
    children,
    variant = 'primary',
    size = 'md',
    type = 'button',
    loading = false,
    disabled = false,
    icon: Icon,
    className = '',
    ...props
  },
  ref
) {
  const isDisabled = disabled || loading;
  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={isDisabled}
      whileHover={!isDisabled ? { y: -1 } : undefined}
      whileTap={!isDisabled ? { scale: 0.97 } : undefined}
      transition={{ duration: 0.12 }}
      className={`inline-flex items-center justify-center rounded-lg font-heading-strict transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer select-none whitespace-nowrap ${VARIANTS[variant] || VARIANTS.primary} ${SIZES[size] || SIZES.md} ${className}`}
      {...props}
    >
      {loading ? (
        <LuLoaderCircle className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
      ) : Icon ? (
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      ) : null}
      {children}
    </motion.button>
  );
});

export default Button;
