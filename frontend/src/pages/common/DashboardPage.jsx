import { useState, useMemo, useEffect } from 'react';
import { useSelector } from 'react-redux';
import { motion } from 'framer-motion';
import { insightService } from '@/services/insightService';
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
  const [liveWidgets, setLiveWidgets] = useState([]);
  const [liveAnalytics, setLiveAnalytics] = useState(null);

  useEffect(() => {
    let active = true;
    insightService
      .getDashboard({ from: fromDate, to: toDate, asOn: toDate })
      .then((res) => {
        if (active) setLiveWidgets(Array.isArray(res?.widgets) ? res.widgets : []);
      })
      .catch(() => {});
    insightService
      .getDashboardAnalytics({ from: fromDate, to: toDate, asOn: toDate })
      .then((res) => {
        if (active) setLiveAnalytics(res || null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [fromDate, toDate]);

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
        {roleCode !== 'AC' && liveWidgets.length > 0 && (
          <div className="mb-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {liveWidgets.slice(0, 5).map((w) => (
              <div
                key={w.key}
                title={w.definition || w.label}
                className="rounded-lg border border-border bg-surface px-3 py-2.5 shadow-xs"
              >
                <p className="text-[11px] font-medium text-muted truncate">{w.label}</p>
                <p className="text-sm font-bold text-main tabular-nums-slashed mt-0.5">
                  {w.unit === 'INR' ? `₹${Number(w.value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : `${w.value} ${w.unit === 'KG' ? 'KG' : ''}`}
                </p>
              </div>
            ))}
          </div>
        )}
        {roleCode === 'OW' && <OwnerDashboardWidgets metrics={filteredMetrics} liveWidgets={liveWidgets} liveAnalytics={liveAnalytics} />}
        {roleCode === 'AC' && <AccountantDashboardWidgets metrics={filteredMetrics} liveWidgets={liveWidgets} liveAnalytics={liveAnalytics} />}
        {roleCode === 'PM' && <PurchaseManagerDashboardWidgets metrics={filteredMetrics} />}
        {roleCode === 'PE' && <PurchaseExecDashboardWidgets metrics={filteredMetrics} />}
        {roleCode === 'SM' && <StoreManagerDashboardWidgets metrics={filteredMetrics} />}
        {roleCode === 'SE' && <SalesExecDashboardWidgets metrics={filteredMetrics} />}

        {liveAnalytics &&
          (liveAnalytics.topCustomers?.length > 0 ||
            liveAnalytics.topVendors?.length > 0 ||
            liveAnalytics.topProducts?.length > 0) && (
            <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-3">
              {liveAnalytics.topCustomers?.length > 0 && (
                <div className="rounded-lg border border-border bg-surface p-3 shadow-xs">
                  <p className="text-xs font-semibold text-main mb-2">Top Customers (Outstanding)</p>
                  <div className="space-y-1.5">
                    {liveAnalytics.topCustomers.map((c) => (
                      <div key={c.id} className="flex items-center justify-between text-xs gap-2">
                        <span className="truncate text-muted">{c.name}</span>
                        <span className="font-semibold text-main tabular-nums-slashed">
                          ₹{Number(c.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {liveAnalytics.topVendors?.length > 0 && (
                <div className="rounded-lg border border-border bg-surface p-3 shadow-xs">
                  <p className="text-xs font-semibold text-main mb-2">Top Vendors (Payable)</p>
                  <div className="space-y-1.5">
                    {liveAnalytics.topVendors.map((v) => (
                      <div key={v.id} className="flex items-center justify-between text-xs gap-2">
                        <span className="truncate text-muted">{v.name}</span>
                        <span className="font-semibold text-main tabular-nums-slashed">
                          ₹{Number(v.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {liveAnalytics.topProducts?.length > 0 && (
                <div className="rounded-lg border border-border bg-surface p-3 shadow-xs">
                  <p className="text-xs font-semibold text-main mb-2">Top Products (Sales)</p>
                  <div className="space-y-1.5">
                    {liveAnalytics.topProducts.map((p) => (
                      <div key={p.id} className="flex items-center justify-between text-xs gap-2">
                        <span className="truncate text-muted">{p.name}</span>
                        <span className="font-semibold text-main tabular-nums-slashed">
                          ₹{Number(p.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
      </div>
    </div>
  );
}
