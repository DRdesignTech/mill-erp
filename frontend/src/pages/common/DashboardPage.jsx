import { useState, useMemo } from 'react';
import { useSelector } from 'react-redux';
import { motion } from 'framer-motion';
import { selectDashboardMetrics } from '@/store/selectors/erpSelectors';
import { selectCurrentRoleObj, selectTheme } from '@/store/slices/authSlice';
import dashboardMillImage from '@/assets/dashboard-mill.png';
import { TODAY_ISO } from '@/utils/constants';
import { formatDate } from '@/utils/formatters';
import { EASE_OUT } from '@/utils/motionConfig';
import DateRangePicker from '@/components/shared/DateRangePicker';
import OwnerDashboardWidgets from '@/components/owner/OwnerDashboardWidgets';
import AccountantDashboardWidgets from '@/components/accountant/AccountantDashboardWidgets';
import PurchaseManagerDashboardWidgets from '@/components/purchaseManager/PurchaseManagerDashboardWidgets';
import PurchaseExecDashboardWidgets from '@/components/purchaseExecutive/PurchaseExecDashboardWidgets';
import StoreManagerDashboardWidgets from '@/components/storeManager/StoreManagerDashboardWidgets';
import SalesExecDashboardWidgets from '@/components/salesExecutive/SalesExecDashboardWidgets';

export default function DashboardPage() {
  const user = useSelector((state) => state.auth.currentUser);
  const roleObj = useSelector(selectCurrentRoleObj);
  const theme = useSelector(selectTheme);
  const isDark = theme === 'dark';
  const metrics = useSelector(selectDashboardMetrics);

  const [fromDate, setFromDate] = useState('2026-06-01');
  const [toDate, setToDate] = useState(TODAY_ISO);

  const filteredMetrics = useMemo(() => {
    // Keep chart sliced by date filter label while retaining live balances
    return { ...metrics, periodLabel: `${formatDate(fromDate)} to ${formatDate(toDate)}` };
  }, [metrics, fromDate, toDate]);

  const roleCode = user?.roleCode || 'OW';

  return (
    <div className="space-y-0">
      <div>
        <div className="flex justify-end md:-mt-9 mb-2.5">
          <div className="bg-surface text-main rounded-lg px-2 py-1 shadow-xs border border-border">
            <DateRangePicker fromDate={fromDate} toDate={toDate} onFromChange={setFromDate} onToChange={setToDate} compact />
          </div>
        </div>
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: EASE_OUT }}
          className="relative pl-0 pr-4 sm:pr-5 pt-4 pb-8 md:pt-5 md:pb-10 md:min-h-[146px] flex flex-col justify-center"
        >
          {/* Seamless 4-edge alpha-feathered foggy image extending lightly past the hero text */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={{
              WebkitMaskImage:
                'linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.88) 14%, black 32%, black 58%, rgba(0,0,0,0.42) 84%, transparent 100%)',
              maskImage:
                'linear-gradient(180deg, transparent 0%, rgba(0,0,0,0.88) 14%, black 32%, black 58%, rgba(0,0,0,0.42) 84%, transparent 100%)',
            }}
          >
            <div
              className="absolute inset-0"
              style={{
                WebkitMaskImage:
                  'linear-gradient(90deg, transparent 0%, transparent 40%, rgba(0,0,0,0.12) 54%, rgba(0,0,0,0.38) 65%, rgba(0,0,0,0.78) 76%, black 86%, black 97%, rgba(0,0,0,0.65) 98.8%, transparent 100%)',
                maskImage:
                  'linear-gradient(90deg, transparent 0%, transparent 40%, rgba(0,0,0,0.12) 54%, rgba(0,0,0,0.38) 65%, rgba(0,0,0,0.78) 76%, black 86%, black 97%, rgba(0,0,0,0.65) 98.8%, transparent 100%)',
              }}
            >
              <img
                src={dashboardMillImage}
                alt=""
                className="h-full w-full object-cover object-right select-none"
              />
            </div>
          </div>

          <div className="relative z-10 max-w-2xl">
            <p className={`text-xs font-semibold uppercase tracking-wider ${isDark ? 'text-palladian/85' : 'text-blue/80'}`}>
              {roleObj?.name} Dashboard • Today: {formatDate(TODAY_ISO)}
            </p>
            <h1 className={`font-hero-display text-2xl sm:text-3xl md:text-[32px] font-extrabold tracking-tight leading-tight mt-0.5 ${isDark ? 'text-white' : 'text-abyss'}`}>
              Welcome, {user?.name}
            </h1>
            <p className={`text-xs mt-1 ${isDark ? 'text-palladian/80' : 'text-abyss/75'}`}>
              Julfkar Rice &amp; Pulses Mill • Financial Year 2026-27 • Period: {filteredMetrics.periodLabel}
            </p>
          </div>
        </motion.div>
      </div>

      <div className="relative z-10 -mt-5">
        {roleCode === 'OW' && <OwnerDashboardWidgets metrics={filteredMetrics} />}
        {roleCode === 'AC' && <AccountantDashboardWidgets metrics={filteredMetrics} />}
        {roleCode === 'PM' && <PurchaseManagerDashboardWidgets metrics={filteredMetrics} />}
        {roleCode === 'PE' && <PurchaseExecDashboardWidgets metrics={filteredMetrics} />}
        {roleCode === 'SM' && <StoreManagerDashboardWidgets metrics={filteredMetrics} />}
        {roleCode === 'SE' && <SalesExecDashboardWidgets metrics={filteredMetrics} />}
      </div>
    </div>
  );
}
