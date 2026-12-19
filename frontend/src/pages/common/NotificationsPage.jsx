import { useState, useEffect, useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router';
import { LuBell, LuCheck, LuExternalLink, LuRefreshCw, LuSettings, LuShield, LuX } from 'react-icons/lu';
import { insightService } from '@/services/insightService';
import { formatDateTime } from '@/utils/formatters';
import { usePermission } from '@/hooks/usePermission';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Select from '@/components/ui/Select';
import Modal from '@/components/ui/Modal';

const CATEGORIES = ['ALL', 'IMPORT', 'APPROVAL', 'PURCHASE', 'PICKUP', 'STOCK', 'PAYMENT', 'SALES', 'BANK', 'SYSTEM'];

function resolveNotificationRoute(n) {
  if (!n?.entityType || !n?.entityId) return null;
  const t = String(n.entityType).toUpperCase();
  if (t === 'PURCHASE') return `/purchases/${n.entityId}`;
  if (t === 'SALES_INVOICE') return `/sales/invoices/${n.entityId}`;
  if (t === 'RECEIPT') return `/receipts/${n.entityId}`;
  if (t === 'PAYMENT') return '/payments';
  if (t === 'EXPENSE') return '/expenses';
  if (t === 'PICKUP') return `/pickups/${n.entityId}`;
  if (t === 'PURCHASE_IMPORT' || t === 'PURCHASE_IMPORT_FILE') return `/purchase-imports/${n.entityId}`;
  if (t === 'BANK_STATEMENT') return `/bank/reconcile/${n.entityId}`;
  return null;
}

export default function NotificationsPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { can } = usePermission();

  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ total: 0, byCategory: {} });
  const [loading, setLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [unreadOnly, setUnreadOnly] = useState(false);

  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefs, setPrefs] = useState([]);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rules, setRules] = useState([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = { pageSize: 50 };
      if (categoryFilter !== 'ALL') params.category = categoryFilter;
      if (unreadOnly) params.unread = 'true';
      const [listRes, countRes] = await Promise.all([
        insightService.listNotifications(params),
        insightService.getNotificationCounts(),
      ]);
      setItems(listRes.items || []);
      setCounts(countRes || { total: 0, byCategory: {} });
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to load notifications.' }));
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, unreadOnly, dispatch]);

  useEffect(() => {
    let active = true;
    const params = { pageSize: 50 };
    if (categoryFilter !== 'ALL') params.category = categoryFilter;
    if (unreadOnly) params.unread = 'true';
    Promise.all([
      insightService.listNotifications(params),
      insightService.getNotificationCounts(),
    ])
      .then(([listRes, countRes]) => {
        if (!active) return;
        setItems(listRes.items || []);
        setCounts(countRes || { total: 0, byCategory: {} });
      })
      .catch((err) => {
        if (active) dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to load notifications.' }));
      });
    return () => {
      active = false;
    };
  }, [categoryFilter, unreadOnly, dispatch]);

  const openPreferences = async () => {
    try {
      const data = await insightService.getNotificationPreferences();
      setPrefs(Array.isArray(data) ? data : []);
      setPrefsOpen(true);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Unable to load preferences.' }));
    }
  };

  const openRules = async () => {
    try {
      const data = await insightService.listNotificationRules();
      setRules(Array.isArray(data) ? data : []);
      setRulesOpen(true);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Unable to load notification rules.' }));
    }
  };

  const handleMarkRead = async (n) => {
    try {
      if (!n.readAt) {
        await insightService.markNotificationRead(n.id);
        loadData();
      }
      const route = resolveNotificationRoute(n);
      if (route) navigate(route);
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to update notification.' }));
    }
  };

  const handleDismiss = async (e, id) => {
    e.stopPropagation();
    try {
      await insightService.dismissNotification(id);
      loadData();
    } catch (err) {
      dispatch(pushToast({ type: 'error', message: err?.message || 'Failed to dismiss notification.' }));
    }
  };

  return (
    <div>
      <PageHeader
        title="Notifications Centre"
        subtitle={`${counts.total} unread alert(s) across Excel uploads, approvals, pickups, payments & stock`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" icon={LuRefreshCw} loading={loading} onClick={loadData}>
              Refresh
            </Button>
            <Button size="sm" variant="outline" icon={LuSettings} onClick={openPreferences}>
              Preferences
            </Button>
            {can('notifications.rules.manage') && (
              <Button size="sm" variant="outline" icon={LuShield} onClick={openRules}>
                Rules
              </Button>
            )}
            {counts.total > 0 && (
              <Button
                size="sm"
                icon={LuCheck}
                onClick={async () => {
                  await insightService.markAllNotificationsRead(categoryFilter !== 'ALL' ? categoryFilter : null);
                  dispatch(pushToast({ type: 'success', message: 'Notifications marked as read.' }));
                  loadData();
                }}
              >
                Mark All Read
              </Button>
            )}
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-48">
          <Select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            options={CATEGORIES.map((c) => ({
              value: c,
              label: c === 'ALL' ? 'All Categories' : `${c}${counts.byCategory?.[c] ? ` (${counts.byCategory[c]})` : ''}`,
            }))}
          />
        </div>
        <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
          <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
          Unread only
        </label>
      </div>

      <div className="space-y-2.5">
        {items.map((n) => {
          const isRead = Boolean(n.readAt);
          return (
            <div
              key={n.id}
              onClick={() => handleMarkRead(n)}
              className={`rounded-lg border p-3.5 flex items-start justify-between gap-3 cursor-pointer transition-colors ${
                isRead ? 'border-border bg-surface/70' : 'border-accent/50 bg-surface shadow-xs'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className={`rounded-lg p-2 shrink-0 ${isRead ? 'bg-surface-alt text-muted' : 'bg-primary text-primary-fg'}`}>
                  <LuBell className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-main">{n.title}</span>
                    <Badge variant={n.severity === 'CRITICAL' ? 'danger' : n.severity === 'WARNING' ? 'warning' : 'info'}>
                      {n.severity}
                    </Badge>
                    <Badge variant="neutral">{n.category}</Badge>
                    {n.count > 1 && <Badge variant="info">x{n.count}</Badge>}
                    {!isRead && <span className="h-2 w-2 rounded-full bg-accent" />}
                  </div>
                  <p className="text-xs text-muted mt-1">{n.body}</p>
                  <p className="text-[11px] text-muted mt-1">{formatDateTime(n.createdAt)}</p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {resolveNotificationRoute(n) && <LuExternalLink className="h-4 w-4 text-muted" />}
                <Button size="xs" variant="ghost" icon={LuX} onClick={(e) => handleDismiss(e, n.id)} title="Dismiss" />
              </div>
            </div>
          );
        })}
        {!loading && items.length === 0 && (
          <div className="rounded-lg border border-border bg-surface p-8 text-center text-xs text-muted">
            No notifications found for the selected filter.
          </div>
        )}
      </div>

      {/* Preferences Modal */}
      <Modal open={prefsOpen} onClose={() => setPrefsOpen(false)} title="Notification Preferences" size="md">
        <div className="space-y-3 text-xs">
          <p className="text-muted">CRITICAL alerts are always delivered in-app regardless of category preference.</p>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {prefs.map((p, idx) => (
              <div key={p.category} className="flex items-center justify-between rounded border border-border px-3 py-2">
                <span className="font-bold">{p.category}</span>
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={p.inApp}
                      onChange={(e) => {
                        const next = [...prefs];
                        next[idx] = { ...p, inApp: e.target.checked };
                        setPrefs(next);
                      }}
                    />
                    In-App
                  </label>
                  <label className="flex items-center gap-1.5 text-muted">
                    <input
                      type="checkbox"
                      checked={p.email}
                      onChange={(e) => {
                        const next = [...prefs];
                        next[idx] = { ...p, email: e.target.checked };
                        setPrefs(next);
                      }}
                    />
                    Email (future)
                  </label>
                </div>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setPrefsOpen(false)}>Cancel</Button>
            <Button
              onClick={async () => {
                await insightService.updateNotificationPreferences(
                  prefs.map((p) => ({ category: p.category, inApp: p.inApp, email: p.email }))
                );
                dispatch(pushToast({ type: 'success', message: 'Preferences saved.' }));
                setPrefsOpen(false);
              }}
            >
              Save Preferences
            </Button>
          </div>
        </div>
      </Modal>

      {/* Owner Rules Modal */}
      <Modal open={rulesOpen} onClose={() => setRulesOpen(false)} title="Notification Rules (Owner)" size="lg">
        <div className="space-y-2 max-h-96 overflow-y-auto text-xs">
          {rules.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 rounded border border-border px-3 py-2">
              <div className="min-w-0">
                <div className="font-bold text-main">{r.eventType}</div>
                <div className="text-muted truncate">{r.titleTemplate}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Badge variant={r.severity === 'CRITICAL' ? 'danger' : r.severity === 'WARNING' ? 'warning' : 'info'}>
                  {r.severity}
                </Badge>
                <Button
                  size="xs"
                  variant={r.enabled ? 'outline' : 'primary'}
                  onClick={async () => {
                    await insightService.updateNotificationRule(r.id, { enabled: !r.enabled, version: r.version });
                    const refreshed = await insightService.listNotificationRules();
                    setRules(Array.isArray(refreshed) ? refreshed : []);
                    dispatch(pushToast({ type: 'success', message: `${r.eventType} ${r.enabled ? 'disabled' : 'enabled'}.` }));
                  }}
                >
                  {r.enabled ? 'Disable' : 'Enable'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
