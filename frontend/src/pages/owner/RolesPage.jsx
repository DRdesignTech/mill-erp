import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import {
  LuSave,
  LuRefreshCw,
  LuCircleAlert,
  LuShieldAlert,
  LuEye,
  LuPlus,
  LuPencil,
  LuCircleCheck,
  LuRotateCcw,
  LuUpload,
  LuDownload,
  LuUsers,
  LuShieldCheck,
  LuSettings,
  LuActivity,
  LuClipboardCheck,
  LuSlidersHorizontal,
  LuKeyRound,
} from 'react-icons/lu';
import {
  fetchRolesAndPermissionsThunk,
  saveRolePermissionsThunk,
} from '@/store/slices/adminSlice';
import { adminService } from '@/services/adminService';
import { pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';

const PERMISSION_LABELS = {
  // Accounting
  'accounting.view': 'View Accounting & Ledgers',
  'accounting.create': 'Create Accounting Entries',
  'accounting.edit': 'Edit Accounting Entries',
  'accounting.accounts.view': 'View Chart of Accounts',
  'accounting.accounts.manage': 'Create & Manage Chart of Accounts',
  'accounting.journal.view': 'View Journal & Contra Vouchers',
  'accounting.journal.create': 'Post New Journal / Contra Vouchers',
  'accounting.journal.control': 'Use Party Control Accounts in Journals',
  'accounting.journal.reverse': 'Reverse Posted Journal Vouchers',
  'accounting.openingbalances.post': 'Post Opening Balances',
  'accounting.periods.view': 'View Financial Years & Period Lock',
  'accounting.periods.manage': 'Manage Financial Years & Lock Dates',
  'accounting.reports.view': 'View Trial Balance, P&L & Balance Sheet',
  // Admin
  'admin.activity': 'View System Activity Log',
  'admin.approvals': 'Configure Approval Rules',
  'admin.roles': 'Manage Roles & Permissions',
  'admin.settings': 'Manage Company & Mill Settings',
  'admin.users': 'Create, Edit & Manage Users',
  // Approvals
  'approvals.policy.manage': 'Manage Approval Policies',
  // Bank
  'bank.view': 'View Company Bank Accounts & Statements',
  'bank.create': 'Add & Edit Company Bank Accounts',
  'bank.approve': 'Approve & Reconcile Bank Transactions',
  // Customers
  'customers.view': 'View Customers List & Details',
  'customers.create': 'Create New Customers',
  'customers.edit': 'Edit & Activate/Deactivate Customers',
  'customers.import': 'Bulk Import Customers (Excel/CSV)',
  // Vendors
  'vendors.view': 'View Vendors & Transporters',
  'vendors.create': 'Create New Vendors & Transporters',
  'vendors.edit': 'Edit & Activate/Deactivate Vendors',
  'vendors.import': 'Bulk Import Vendors (Excel/CSV)',
  'vendors.sensitive': 'View Unmasked Vendor Bank & PAN Details',
  // Purchases & Imports
  'purchases.view': 'View Purchase Bills',
  'purchases.create': 'Create New Purchase Bills',
  'purchases.edit': 'Edit Purchase Bills & Returns',
  'purchases.approve': 'Approve Purchase Bills',
  'imports.view': 'View Excel Purchase Upload History',
  'imports.create': 'Upload Excel Purchase Files',
  'imports.edit': 'Map Columns in Excel Imports',
  'imports.approve': 'Approve & Commit Excel Imports',
  'pickups.view': 'View Material Pickups',
  'pickups.create': 'Create & Update Material Pickups',
  // Inventory & Production
  'inventory.view': 'View Stock, Products & Warehouses',
  'inventory.create': 'Create Products & Warehouses',
  'inventory.edit': 'Manage Products, Warehouses & Stock Movements',
  'production.view': 'View Production Batches',
  // Sales, Receipts, Payments, Expenses
  'sales.view': 'View Sales Invoices',
  'sales.create': 'Create Sales Invoices',
  'sales.notes': 'Manage Sales Returns & Credit/Debit Notes',
  'receipts.view': 'View Customer Receipts',
  'receipts.create': 'Create Customer Receipts',
  'receipts.edit': 'Edit Customer Receipts',
  'receipts.approve': 'Approve Customer Receipts',
  'receipts.screenshots': 'View Customer Payment Screenshots',
  'payments.view': 'View Vendor Payments & Advances',
  'payments.create': 'Create Vendor Payments & Refunds',
  'payments.edit': 'Edit Vendor Payments',
  'payments.approve': 'Approve Vendor Payments',
  'expenses.view': 'View Mill & Operational Expenses',
  'expenses.create': 'Create Expense Entries',
  'expenses.approve': 'Approve Expense Entries',
  // Documents & Reports
  'documents.view': 'View Document Centre',
  'documents.financial': 'View & Delete Financial Documents',
  'reports.view': 'View Reports Hub',
  'reports.purchase': 'View Purchase Reports',
  'reports.sales': 'View Sales Reports',
  'reports.pickup': 'View Pickup Reports',
  'reports.stock': 'View Stock & Inventory Reports',
  'reports.finance': 'View Financial Reports',
  'reports.export': 'Export Reports to Excel / PDF',
};

const WORD_OVERRIDES = {
  openingbalances: 'Opening Balances',
  gst: 'GST',
  pnl: 'P&L',
};

function formatPermissionLabel(perm) {
  const key = String(perm?.key || '');
  if (PERMISSION_LABELS[key]) return PERMISSION_LABELS[key];
  if (perm?.label) return perm.label;
  const parts = key.split('.').filter(Boolean);
  if (!parts.length) return '';
  const words = parts.map((p) => {
    const lower = p.toLowerCase();
    if (WORD_OVERRIDES[lower]) return WORD_OVERRIDES[lower];
    return lower.charAt(0).toUpperCase() + lower.slice(1).replace(/[_-]+/g, ' ');
  });
  if (words.length === 1) return words[0];
  const [moduleName, ...rest] = words;
  return `${rest.join(' ')} (${moduleName})`;
}

function getPermissionMeta(key = '') {
  const k = key.toLowerCase();
  if (k.includes('reverse') || k.includes('cancel') || k.includes('delete')) {
    return { Icon: LuRotateCcw, color: 'text-red-600 bg-red-50 border-red-200' };
  }
  if (k.includes('approve')) {
    return { Icon: LuCircleCheck, color: 'text-emerald-700 bg-emerald-50 border-emerald-200' };
  }
  if (k.includes('create') || k.includes('post')) {
    return { Icon: LuPlus, color: 'text-green-700 bg-green-50 border-green-200' };
  }
  if (k.includes('edit') || k.includes('manage')) {
    return { Icon: LuPencil, color: 'text-amber-700 bg-amber-50 border-amber-200' };
  }
  if (k.includes('import') || k.includes('upload')) {
    return { Icon: LuUpload, color: 'text-indigo-700 bg-indigo-50 border-indigo-200' };
  }
  if (k.includes('export')) {
    return { Icon: LuDownload, color: 'text-teal-700 bg-teal-50 border-teal-200' };
  }
  if (k.includes('users')) {
    return { Icon: LuUsers, color: 'text-sky-700 bg-sky-50 border-sky-200' };
  }
  if (k.includes('roles')) {
    return { Icon: LuShieldCheck, color: 'text-purple-700 bg-purple-50 border-purple-200' };
  }
  if (k.includes('settings')) {
    return { Icon: LuSettings, color: 'text-slate-700 bg-slate-100 border-slate-200' };
  }
  if (k.includes('activity')) {
    return { Icon: LuActivity, color: 'text-orange-700 bg-orange-50 border-orange-200' };
  }
  if (k.includes('approvals')) {
    return { Icon: LuClipboardCheck, color: 'text-emerald-700 bg-emerald-50 border-emerald-200' };
  }
  if (k.includes('control')) {
    return { Icon: LuSlidersHorizontal, color: 'text-amber-700 bg-amber-50 border-amber-200' };
  }
  if (k.includes('view')) {
    return { Icon: LuEye, color: 'text-blue-700 bg-blue-50 border-blue-200' };
  }
  return { Icon: LuKeyRound, color: 'text-muted bg-surface-alt border-border' };
}

export default function RolesPage() {
  const dispatch = useDispatch();
  const rawRoles = useSelector((state) => state.admin.roles);
  const rawPermsList = useSelector((state) => state.admin.permissionsList);
  const roles = useMemo(() => (Array.isArray(rawRoles) ? rawRoles : []), [rawRoles]);
  const permissionsList = useMemo(() => (Array.isArray(rawPermsList) ? rawPermsList : []), [rawPermsList]);
  const rolesLoading = useSelector((state) => state.admin.rolesLoading);
  const rolesError = useSelector((state) => state.admin.rolesError);
  const rolesSaving = useSelector((state) => state.admin.rolesSaving);

  const [selectedRoleId, setSelectedRoleId] = useState(null);
  const [draftPerms, setDraftPerms] = useState(null);
  const [saveError, setSaveError] = useState('');
  const [pendingGrantPerm, setPendingGrantPerm] = useState(null);

  useEffect(() => {
    dispatch(fetchRolesAndPermissionsThunk());
  }, [dispatch]);

  const activeRole = useMemo(() => {
    if (!roles.length) return null;
    if (selectedRoleId) {
      const found = roles.find((r) => r.id === selectedRoleId);
      if (found) return found;
    }
    return roles.find((r) => r.code !== 'OW') || roles[0];
  }, [roles, selectedRoleId]);

  const permsForRole = useMemo(() => {
    if (Array.isArray(draftPerms)) return draftPerms;
    return activeRole?.permissions || [];
  }, [draftPerms, activeRole]);

  const permissionModules = useMemo(() => {
    const grouped = new Map();
    permissionsList.forEach((p) => {
      const mod = p.module || 'general';
      if (!grouped.has(mod)) {
        grouped.set(mod, {
          key: mod,
          label: mod.charAt(0).toUpperCase() + mod.slice(1),
          permissions: [],
        });
      }
      grouped.get(mod).permissions.push(p);
    });
    return Array.from(grouped.values());
  }, [permissionsList]);

  const isOwnerRole = activeRole?.code === 'OW';

  const handleSelectRole = (role) => {
    setSelectedRoleId(role.id);
    setDraftPerms(null);
    setSaveError('');
    if (/^[0-9a-f-]{36}$/i.test(role.id)) {
      adminService.getRole(role.id)
        .then((fresh) => {
          if (Array.isArray(fresh?.permissions)) setDraftPerms(fresh.permissions);
        })
        .catch(() => {});
    }
  };

  const togglePerm = (permObj) => {
    if (!activeRole || isOwnerRole) return;
    const current = permsForRole;
    const exists = current.includes(permObj.key);
    if (!exists) {
      setPendingGrantPerm(permObj);
      return;
    }
    setDraftPerms(current.filter((p) => p !== permObj.key));
    setSaveError('');
  };

  const handleConfirmGrant = () => {
    if (!pendingGrantPerm || !activeRole || isOwnerRole) return;
    const current = permsForRole;
    if (!current.includes(pendingGrantPerm.key)) {
      setDraftPerms([...current, pendingGrantPerm.key]);
    }
    setSaveError('');
    setPendingGrantPerm(null);
  };

  const handleSave = async () => {
    if (!activeRole || isOwnerRole) return;
    setSaveError('');
    try {
      await dispatch(
        saveRolePermissionsThunk({
          roleId: activeRole.id,
          permissions: permsForRole,
        }),
      ).unwrap();
      setDraftPerms(null);
      dispatch(
        pushToast({
          type: 'success',
          message: `Permissions saved for ${activeRole.name} (${activeRole.code}).`,
        }),
      );
    } catch (err) {
      const msg = err?.message || 'Failed to save role permissions.';
      setSaveError(msg);
      dispatch(pushToast({ type: 'error', message: msg }));
    }
  };

  return (
    <div>
      <PageHeader
        title="Roles & Permissions Matrix"
        subtitle="Configure module and action keys per role. Changes take effect immediately across menus, routes, and buttons."
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={LuRefreshCw}
              onClick={() => {
                setDraftPerms(null);
                setSaveError('');
                dispatch(fetchRolesAndPermissionsThunk());
              }}
              disabled={rolesLoading}
            >
              Refresh
            </Button>
            <Button
              size="sm"
              icon={LuSave}
              loading={rolesSaving}
              onClick={handleSave}
              disabled={!activeRole || isOwnerRole || rolesLoading}
            >
              Save Permissions
            </Button>
          </div>
        }
      />

      {(rolesError || saveError) && (
        <div
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
          role="alert"
        >
          <div className="flex items-center gap-2">
            <LuCircleAlert className="h-4 w-4 shrink-0" />
            <span>{saveError || rolesError}</span>
          </div>
          {rolesError && (
            <Button size="xs" variant="outline" onClick={() => dispatch(fetchRolesAndPermissionsThunk())}>
              Retry
            </Button>
          )}
        </div>
      )}

      {rolesLoading && !roles.length ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center text-xs text-muted">
          Loading roles and permissions...
        </div>
      ) : !roles.length ? (
        <div className="rounded-xl border border-border bg-surface p-6 text-center text-xs text-muted">
          No roles found.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 mb-4">
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => handleSelectRole(r)}
                className={`rounded-lg border px-3 py-2 text-xs font-heading-strict cursor-pointer transition-colors ${
                  activeRole?.id === r.id
                    ? 'bg-secondary text-secondary-fg border-secondary font-bold'
                    : 'bg-surface text-main border-border hover:bg-surface-alt'
                }`}
              >
                {r.name} ({r.code})
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {permissionModules.map((mod) => (
              <Card key={mod.key} title={mod.label}>
                <div className="space-y-2">
                  {mod.permissions.map((perm) => {
                    const checked = permsForRole.includes(perm.key);
                    const { Icon, color } = getPermissionMeta(perm.key);
                    return (
                      <label key={perm.id || perm.key} className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1.5 border-b border-border/40 last:border-b-0">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${color}`}>
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <span className="text-main font-medium block truncate">{formatPermissionLabel(perm)}</span>
                            <span className="text-[10px] text-muted font-mono block truncate">{perm.key}</span>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isOwnerRole}
                          onChange={() => togglePerm(perm)}
                          className="h-4 w-4 accent-truffle cursor-pointer"
                        />
                      </label>
                    );
                  })}
                </div>
              </Card>
            ))}
          </div>
        </>
      )}

      <Modal
        open={Boolean(pendingGrantPerm)}
        onClose={() => setPendingGrantPerm(null)}
        title="Confirm Permission Allocation"
        size="sm"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-full bg-warning-soft text-warning border border-warning/30 flex items-center justify-center shrink-0">
              <LuShieldAlert className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-main">
                Grant new access to {activeRole?.name}
              </p>
              <p className="text-xs text-muted leading-relaxed">
                <strong>{activeRole?.name} ({activeRole?.code})</strong> does not currently have this permission. You are allocating it from your administrator account.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface-alt/70 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Target Role</span>
              <span className="font-semibold text-main">
                {activeRole?.name} ({activeRole?.code})
              </span>
            </div>
            {pendingGrantPerm?.module && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">Module</span>
                <span className="capitalize font-medium text-main">{pendingGrantPerm.module}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Permission</span>
              <code className="font-mono font-semibold text-main bg-surface px-2 py-0.5 rounded-md border border-border">
                {pendingGrantPerm?.key}
              </code>
            </div>
          </div>

          <p className="text-[11px] text-muted">
            After confirming, click <strong>Save Permissions</strong> to apply your changes.
          </p>

          <div className="flex justify-end pt-1">
            <Button type="button" onClick={handleConfirmGrant}>
              Confirm Allocation
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
