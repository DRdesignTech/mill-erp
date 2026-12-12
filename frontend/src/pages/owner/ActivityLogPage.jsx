import { useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuRefreshCw, LuCircleAlert } from 'react-icons/lu';
import { fetchActivityLogsThunk } from '@/store/slices/adminSlice';
import { useTableFilters } from '@/hooks/useTableFilters';
import { formatDateTime } from '@/utils/formatters';
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Select from '@/components/ui/Select';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';

const ACTION_TEXT = {
  LOGIN_SUCCESS: 'Signed in',
  LOGIN_FAILED: 'Sign-in failed',
  LOGOUT: 'Signed out',
  TOKEN_REFRESHED: 'Session refreshed',
  PASSWORD_CHANGED: 'Password changed',
  PASSWORD_RESET: 'Password reset',
  PARTY_CREATED: 'Party created',
  PARTY_UPDATED: 'Party updated',
  PARTY_ACTIVATED: 'Party activated',
  PARTY_DEACTIVATED: 'Party deactivated',
  USER_CREATED: 'User created',
  USER_UPDATED: 'User updated',
  USER_ACTIVATED: 'User activated',
  USER_DEACTIVATED: 'User deactivated',
  ROLE_CREATED: 'Role created',
  ROLE_UPDATED: 'Role updated',
  ROLE_PERMISSIONS_UPDATED: 'Role permissions updated',
  COMPANY_BANK_CREATED: 'Bank account created',
  COMPANY_BANK_UPDATED: 'Bank account updated',
  COMPANY_BANK_ACTIVATED: 'Bank account activated',
  COMPANY_BANK_DEACTIVATED: 'Bank account deactivated',
  COMPANY_BANK_MADE_DEFAULT: 'Bank account set as default',
};

// Human labels for the fields we store in the before/after snapshot.
const FIELD_LABELS = {
  accountLast4: 'A/c ending',
  accountNumber: 'A/c number',
  bankName: 'Bank',
  ifsc: 'IFSC',
  branch: 'Branch',
  label: 'Account name',
  name: 'Name',
  code: 'Code',
  userCode: 'User code',
  email: 'Email',
  phone: 'Phone',
  gstin: 'GSTIN',
  partyType: 'Party type',
  openingBalancePaise: 'Opening balance',
  amountPaise: 'Amount',
  status: 'Status',
};

// Ids, secrets and timestamps add no value for a reader.
const HIDDEN_FIELDS = new Set([
  'id',
  'userId',
  'companyId',
  'roleId',
  'partyId',
  'entityId',
  'requestId',
  'ip',
  'password',
  'passwordHash',
  'token',
  'refreshToken',
  'permissions',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const humanize = (key) =>
  String(key)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, (c) => c.toUpperCase());

const fieldLabel = (key) => FIELD_LABELS[key] || humanize(key);

/** Turn one stored value into a short readable text. Returns '' when the value is noise. */
function readableValue(key, value) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    const v = value.trim();
    if (!v || UUID_RE.test(v)) return '';
    if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return '';
    return v;
  }
  if (Array.isArray(value)) return value.length ? `${value.length} items` : '';
  if (typeof value === 'object') {
    const nested = Object.entries(value)
      .filter(([k]) => !HIDDEN_FIELDS.has(k))
      .map(([k, v]) => readableValue(k, v))
      .filter(Boolean)
      .slice(0, 2);
    return nested.join(', ');
  }
  return '';
}

/** Snapshot can arrive as an object or as a JSON string. */
function readSnapshot(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return Array.isArray(raw) ? null : raw;
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) return { note: text };
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return { note: text };
  }
}

/** Build a short, readable activity line plus small status chips. */
function formatActivitySummary(log) {
  const snapshot = readSnapshot(log.after) || readSnapshot(log.details) || null;
  const actionText = ACTION_TEXT[log.action] || humanize(log.action || '') || 'Activity';
  const chips = [];

  if (!snapshot) {
    return { text: actionText, chips };
  }

  if (Array.isArray(snapshot.permissions)) {
    const roleLabel = snapshot.code ? `Role ${snapshot.code}` : 'Role';
    return { text: `${roleLabel} permissions updated`, chips: [`${snapshot.permissions.length} permissions`] };
  }

  if (snapshot.code) chips.push(String(snapshot.code));
  if (snapshot.userCode) chips.push(String(snapshot.userCode));
  if (typeof snapshot.isActive === 'boolean') chips.push(snapshot.isActive ? 'Active' : 'Inactive');

  const fields = Object.entries(snapshot)
    .filter(([key]) => !HIDDEN_FIELDS.has(key))
    .filter(([key]) => !['code', 'userCode', 'isActive', 'note'].includes(key))
    .map(([key, value]) => {
      const text = readableValue(key, value);
      return text ? `${fieldLabel(key)}: ${text}` : '';
    })
    .filter(Boolean)
    .slice(0, 3);

  const note = typeof snapshot.note === 'string' ? snapshot.note : '';
  const text = [actionText, fields.join(' • ') || note].filter(Boolean).join(' — ');
  return { text, chips };
}

export default function ActivityLogPage() {
  const dispatch = useDispatch();
  const rawLogs = useSelector((state) => state.admin.activityLogs);
  const activityLoading = useSelector((state) => state.admin.activityLoading);
  const activityError = useSelector((state) => state.admin.activityError);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({
    module: 'ALL',
    sortBy: 'timestamp',
    sortDir: 'desc',
    pageSize: 12,
  });

  useEffect(() => {
    dispatch(fetchActivityLogsThunk({ pageSize: 100 }));
  }, [dispatch]);

  const logs = useMemo(() => {
    const list = Array.isArray(rawLogs) ? rawLogs : [];
    return list.map((l) => {
      const userName = l.user?.name || l.userName || 'System';
      const userEmail = l.user?.email || l.userEmail || '';
      const roleCode = l.user?.role?.code || l.roleCode || '';
      const mod = humanize(l.entityType || l.module || 'System');
      const summary = formatActivitySummary(l);
      const details = [summary.text, ...summary.chips].filter(Boolean).join(' • ');
      return {
        ...l,
        timestamp: l.createdAt || l.timestamp,
        userName,
        userEmail,
        roleCode,
        module: mod,
        details,
        summary,
      };
    });
  }, [rawLogs]);

  const modules = useMemo(() => [...new Set(logs.map((l) => l.module))].sort(), [logs]);

  const filtered = useMemo(() => {
    const q = filters.q.toLowerCase();
    return logs.filter((l) => {
      if (filters.module !== 'ALL' && l.module !== filters.module) return false;
      if (
        q &&
        !l.details.toLowerCase().includes(q) &&
        !l.userName.toLowerCase().includes(q) &&
        !String(l.action || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, filters]);

  const actCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    actCol({
      key: 'timestamp',
      label: 'Date & Time (IST)',
      sortable: true,
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDateTime(r.timestamp),
    }),
    actCol({
      key: 'userName',
      label: 'User',
      sortable: true,
      render: (r) => (
        <div className="flex flex-col leading-tight">
          <span className="font-medium text-main">
            {renderTruncated(
              r.roleCode ? `${r.userName} (${r.roleCode})` : r.userName,
              'max-w-[140px] xl:max-w-[200px] 2xl:max-w-[240px]',
            )}
          </span>
          {r.userEmail && (
            <span className="text-[11px] text-muted">
              {renderTruncated(r.userEmail, 'max-w-[140px] xl:max-w-[200px] 2xl:max-w-[240px]')}
            </span>
          )}
        </div>
      ),
    }),
    actCol({
      key: 'module',
      label: 'Module',
      sortable: true,
      render: (r) => renderTruncated(r.module, 'max-w-[100px] xl:max-w-[145px]'),
    }),
    actCol({
      key: 'action',
      label: 'Action',
      render: (r) => (
        <Badge
          status={r.action === 'Cancelled' || r.action === 'Rejected' || r.action === 'LOGIN_FAILED' ? 'Cancelled' : 'Approved'}
          className={COMPACT_BADGE}
        >
          {r.action}
        </Badge>
      ),
    }),
    actCol({
      key: 'details',
      label: 'Activity Details',
      render: (r) => {
        const { text, chips = [] } = r.summary || {};
        return (
          <div className="flex flex-wrap items-center gap-1.5 max-w-[240px] lg:max-w-[280px] xl:max-w-[440px] 2xl:max-w-[580px]">
            {text && (
              <span className="text-xs text-main truncate" title={text}>
                {text}
              </span>
            )}
            {chips.map((chip) => {
              const isActiveChip = chip === 'Active';
              const isInactiveChip = chip === 'Inactive';
              return (
                <span
                  key={chip}
                  className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold border ${
                    isActiveChip
                      ? 'bg-success-soft text-success border-success/30'
                      : isInactiveChip
                        ? 'bg-danger-soft text-danger border-danger/30'
                        : 'bg-surface-alt text-muted border-border font-mono'
                  }`}
                >
                  {chip}
                </span>
              );
            })}
          </div>
        );
      },
    }),
  ];

  return (
    <div>
      <PageHeader
        title="Activity & Audit Log"
        subtitle="Immutable audit trail of creates, edits, approvals, rejections, and cancellations"
        actions={
          <Button
            variant="outline"
            icon={LuRefreshCw}
            onClick={() => dispatch(fetchActivityLogsThunk({ pageSize: 100 }))}
            disabled={activityLoading}
          >
            Refresh
          </Button>
        }
      />

      {activityError && (
        <div
          className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
          role="alert"
        >
          <div className="flex items-center gap-2">
            <LuCircleAlert className="h-4 w-4 shrink-0" />
            <span>{activityError}</span>
          </div>
          <Button size="xs" variant="outline" onClick={() => dispatch(fetchActivityLogsThunk({ pageSize: 100 }))}>
            Retry
          </Button>
        </div>
      )}

      <FilterBar
        searchValue={filters.q}
        onSearchChange={(v) => setFilter('q', v)}
        searchPlaceholder="Search user, action, or details..."
        onReset={resetFilters}
      >
        <Select
          value={filters.module}
          onChange={(e) => setFilter('module', e.target.value)}
          options={[{ value: 'ALL', label: 'All Modules' }, ...modules.map((m) => ({ value: m, label: m }))]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={filtered}
        loading={activityLoading}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="logs"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-activity-log"
      />
    </div>
  );
}
