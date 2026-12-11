import { useId } from 'react';
import { motion } from 'framer-motion';
import { SPRING_SNAPPY } from '@/utils/motionConfig';

export default function Tabs({ tabs = [], activeTab, onChange, className = '' }) {
  const pillId = useId();
  return (
    <div className={`flex items-center gap-1 border-b border-border overflow-x-auto ${className}`} role="tablist">
      {tabs.map((tab) => {
        const active = tab.key === activeTab;
        const Icon = tab.icon;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.key)}
            className={`relative inline-flex items-center gap-1.5 px-3 py-2 text-[13px] whitespace-nowrap transition-colors cursor-pointer ${
              active
                ? 'text-accent font-medium'
                : 'text-muted hover:text-main'
            }`}
          >
            {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums-slashed ${
                  active ? 'bg-accent/15 text-accent' : 'bg-surface-alt text-muted'
                }`}
              >
                {tab.count}
              </span>
            )}
            {active && (
              <motion.span
                layoutId={`tab-underline-${pillId}`}
                transition={SPRING_SNAPPY}
                className="absolute bottom-0 left-0 right-0 h-0.5 bg-accent"
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
