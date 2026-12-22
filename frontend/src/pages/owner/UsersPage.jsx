import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import {
  LuPlus,
  LuPencil,
  LuBan,
  LuCircleCheck,
  LuKeyRound,
  LuRefreshCw,
  LuCircleAlert,
  LuEye,
  LuEyeOff,
  LuUsers,
  LuShieldCheck,
} from 'react-icons/lu';
import {
  fetchUsersThunk,
  saveUserThunk,
  toggleUserStatusThunk,
  resetUserPasswordThunk,
} from '@/store/slices/adminSlice';
import { adminService } from '@/services/adminService';
import { pushToast } from '@/store/actions';
import { ROLES } from '@/utils/constants';
import { isValidMobile } from '@/utils/validators';
import { formatDateTime } from '@/utils/formatters';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import Tabs from '@/components/ui/Tabs';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

const ROLE_BADGE_CLASS = {
  OW: 'bg-truffle/10 text-truffle border-truffle/25',
  AC: 'bg-blue/10 text-blue border-blue/25',
  PM: 'bg-warning/15 text-warning border-warning/30',
  PE: 'bg-warning/10 text-warning border-warning/25',
  SM: 'bg-success/10 text-success border-success/25',
  SE: 'bg-blue/10 text-blue border-blue/25',
};

function getUserStatus(u) {
  if (typeof u?.isActive === 'boolean') {
    return u.isActive ? 'Active' : 'Inactive';
  }
  return u?.status || 'Inactive';
}

function getRoleName(roleCode, roleName) {
  return roleName || ROLES.find((r) => r.code === roleCode)?.name || roleCode || 'Staff';
}

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function UsersPage() {
  const dispatch = useDispatch();
  const users = useSelector((state) => state.admin.users);
  const usersLoading = useSelector((state) => state.admin.usersLoading);
  const usersError = useSelector((state) => state.admin.usersError);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, resetFilters } = useTableFilters({
    role: 'ALL',
    status: 'ALL',
    sortBy: 'name',
    sortDir: 'asc',
    pageSize: 50,
  });

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    name: '',
    email: '',
    mobile: '',
    roleCode: 'PE',
    designation: '',
    password: '',
  });
  const [err, setErr] = useState('');
  const [fieldErrors, setFieldErrors] = useState([]);
  const [saving, setSaving] = useState(false);

  // Admin Reset Password modal state
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPassValue, setResetPassValue] = useState('');
  const [resetErr, setResetErr] = useState('');
  const [resetSaving, setResetSaving] = useState(false);

  const [statusTarget, setStatusTarget] = useState(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);

  useEffect(() => {
    dispatch(fetchUsersThunk());
  }, [dispatch]);

  const normalizedUsers = useMemo(
    () =>
      users.map((u) => ({
        ...u,
        status: getUserStatus(u),
        lastLogin: u.lastLoginAt || u.lastLogin || null,
        displayRole: getRoleName(u.roleCode, u.roleName),
      })),
    [users],
  );

  const summary = useMemo(() => {
    const active = normalizedUsers.filter((u) => u.status === 'Active').length;
    const inactive = normalizedUsers.length - active;
    const activeRoles = new Set(normalizedUsers.map((u) => u.roleCode).filter(Boolean)).size;
    return {
      total: normalizedUsers.length,
      active,
      inactive,
      activeRoles,
    };
  }, [normalizedUsers]);

  const tabItems = useMemo(() => {
    const counts = {};
    for (const u of normalizedUsers) {
      counts[u.roleCode] = (counts[u.roleCode] || 0) + 1;
    }
    return [
      { key: 'ALL', label: 'All Roles', count: normalizedUsers.length },
      ...ROLES.map((r) => ({
        key: r.code,
        label: r.name,
        count: counts[r.code] || 0,
      })),
    ];
  }, [normalizedUsers]);

  const filtered = useMemo(() => {
    const q = filters.q.toLowerCase();
    return normalizedUsers.filter((u) => {
      if (filters.role !== 'ALL' && u.roleCode !== filters.role) return false;
      if (filters.status !== 'ALL' && u.status !== filters.status) return false;
      if (
        q &&
        !u.name?.toLowerCase().includes(q) &&
        !u.email?.toLowerCase().includes(q) &&
        !u.userCode?.toLowerCase().includes(q) &&
        !u.mobile?.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [normalizedUsers, filters]);

  const groupedSections = useMemo(() => {
    const order = ROLES.map((r) => r.code);
    const map = new Map();
    for (const u of filtered) {
      const key = u.roleCode || 'OTHER';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(u);
    }

    const keys = [...map.keys()].sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia === -1 && ib === -1) return a.localeCompare(b);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });

    return keys.map((roleCode) => ({
      roleCode,
      roleName: getRoleName(roleCode, map.get(roleCode)?.[0]?.roleName),
      users: map.get(roleCode).sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    }));
  }, [filtered]);

  const getFieldErr = (name) => fieldErrors.find((f) => f.field === name)?.message || '';

  const openModal = async (user = null) => {
    setErr('');
    setFieldErrors([]);
    if (user) {
      let fresh = user;
      if (/^[0-9a-f-]{36}$/i.test(user.id)) {
        try {
          fresh = await adminService.getUser(user.id);
        } catch {
          fresh = user;
        }
      }
      setEditing(fresh);
      setForm({
        id: fresh.id,
        version: fresh.version,
        name: fresh.name || '',
        email: fresh.email || '',
        mobile: fresh.mobile || '',
        roleCode: fresh.roleCode || 'PE',
        designation: fresh.designation || '',
        password: '',
      });
    } else {
      setEditing(null);
      setForm({
        name: '',
        email: '',
        mobile: '',
        roleCode: filters.role !== 'ALL' ? filters.role : 'PE',
        designation: '',
        password: '',
      });
    }
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setErr('');
    setFieldErrors([]);
    if (!form.name.trim() || !form.email.trim()) {
      return setErr('Name and email are required.');
    }
    if (!isValidMobile(form.mobile)) {
      return setErr('Enter a valid 10-digit Indian mobile number.');
    }
    if (!editing && form.password && form.password.length < 8) {
      return setErr('Initial password must be at least 8 characters.');
    }

    setSaving(true);
    try {
      const res = await dispatch(saveUserThunk(form)).unwrap();
      const saved = res?.user || res;
      dispatch(
        pushToast({
          type: 'success',
          message: `User ${saved?.name || form.name} ${editing ? 'updated' : 'created'}.`,
        }),
      );
      setModalOpen(false);
    } catch (apiErr) {
      setErr(apiErr?.message || 'Failed to save user.');
      setFieldErrors(apiErr?.fields || []);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = (user) => {
    setStatusTarget(user);
  };

  const confirmToggleStatus = async () => {
    if (!statusTarget) return;
    const nextActive = statusTarget.status !== 'Active';
    setStatusSaving(true);
    try {
      await dispatch(toggleUserStatusThunk({ id: statusTarget.id, isActive: nextActive })).unwrap();
      dispatch(
        pushToast({
          type: 'info',
          message: `${statusTarget.name} marked ${nextActive ? 'Active' : 'Inactive'}.`,
        }),
      );
      setStatusTarget(null);
    } catch (apiErr) {
      dispatch(
        pushToast({
          type: 'error',
          message: apiErr?.message || 'Failed to update user status.',
        }),
      );
    } finally {
      setStatusSaving(false);
    }
  };

  const openResetModal = (user) => {
    setResetTarget(user);
    setResetPassValue('');
    setResetErr('');
  };

  const handleAdminResetPassword = async (e) => {
    e.preventDefault();
    setResetErr('');
    if (resetPassValue && resetPassValue.length < 8) {
      return setResetErr('Password must be at least 8 characters.');
    }
    setResetSaving(true);
    try {
      const res = await dispatch(
        resetUserPasswordThunk({
          id: resetTarget.id,
          password: resetPassValue || undefined,
        }),
      ).unwrap();
      dispatch(
        pushToast({
          type: 'success',
          message: res?.message || `Password reset for ${resetTarget.name}.`,
        }),
      );
      setResetTarget(null);
    } catch (apiErr) {
      setResetErr(apiErr?.message || 'Failed to reset password.');
    } finally {
      setResetSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Team & User Management"
        subtitle="Manage employee accounts organized by department and role."
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              icon={LuRefreshCw}
              onClick={() => dispatch(fetchUsersThunk())}
              disabled={usersLoading}
            >
              Refresh
            </Button>
            <Button size="sm" icon={LuPlus} onClick={() => openModal(null)}>
              Add User
            </Button>
          </div>
        }
      />

      {usersError && (
        <div
          className="flex items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
          role="alert"
        >
          <div className="flex items-center gap-2">
            <LuCircleAlert className="h-4 w-4 shrink-0" />
            <span>{usersError}</span>
          </div>
          <Button size="xs" variant="outline" onClick={() => dispatch(fetchUsersThunk())}>
            Retry
          </Button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Total Staff</span>
            <LuUsers className="h-4 w-4 text-accent" />
          </div>
          <p className="mt-1 text-xl font-bold text-main tabular-nums-slashed">{summary.total}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Active Accounts</span>
            <LuCircleCheck className="h-4 w-4 text-success" />
          </div>
          <p className="mt-1 text-xl font-bold text-success tabular-nums-slashed">{summary.active}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Inactive Accounts</span>
            <LuBan className="h-4 w-4 text-muted" />
          </div>
          <p className="mt-1 text-xl font-bold text-main tabular-nums-slashed">{summary.inactive}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3 shadow-xs">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Roles Covered</span>
            <LuShieldCheck className="h-4 w-4 text-blue" />
          </div>
          <p className="mt-1 text-xl font-bold text-main tabular-nums-slashed">
            {summary.activeRoles} / {ROLES.length}
          </p>
        </div>
      </div>

      {/* Role Filter Tabs */}
      <Tabs tabs={tabItems} activeTab={filters.role} onChange={(val) => setFilter('role', val)} />

      {/* Search & Status Filter */}
      <FilterBar
        searchValue={filters.q}
        onSearchChange={(v) => setFilter('q', v)}
        searchPlaceholder="Search name, email, mobile, or employee code..."
        onReset={resetFilters}
      >
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Status' },
            { value: 'Active', label: 'Active Only' },
            { value: 'Inactive', label: 'Inactive Only' },
          ]}
        />
      </FilterBar>

      {/* Section-Wise Role Groups */}
      {usersLoading && normalizedUsers.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-8 text-center text-xs text-muted">
          Loading team members...
        </div>
      ) : groupedSections.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-surface p-10 text-center text-xs text-muted">
          No users match your current filter.
        </div>
      ) : (
        <div className="space-y-6">
          {groupedSections.map((section) => {
            const badgeClass = ROLE_BADGE_CLASS[section.roleCode] || 'bg-surface-alt text-main border-border';

            return (
              <section key={section.roleCode} className="rounded-xl border border-border bg-surface shadow-xs overflow-hidden">
                <div className="flex items-center justify-between border-b border-border bg-surface-alt/50 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${badgeClass}`}>
                      {section.roleName}
                    </span>
                    <span className="text-xs font-medium text-muted">
                      {section.users.length} {section.users.length === 1 ? 'member' : 'members'}
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-border bg-surface text-[11px] font-bold uppercase tracking-wide text-muted">
                        <th className="px-4 py-2.5">Employee</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Employee ID</th>
                        <th className="px-4 py-2.5">Email</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Mobile</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Last Login</th>
                        <th className="px-4 py-2.5 whitespace-nowrap">Status</th>
                        <th className="px-4 py-2.5 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-[13px]">
                      {section.users.map((u) => (
                        <tr key={u.id} className="hover:bg-surface-alt/35 transition-colors align-middle">
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="h-8 w-8 shrink-0 rounded-full bg-accent/15 text-accent font-bold text-[11px] flex items-center justify-center">
                                {getInitials(u.name)}
                              </div>
                              <div className="min-w-0">
                                <div className="font-semibold text-main truncate">{u.name}</div>
                                <div className="text-[11px] text-muted truncate">{u.designation || section.roleName}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap text-xs font-medium text-muted tabular-nums-slashed">
                            {u.userCode || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-main">
                            <span className="block max-w-[210px] truncate" title={u.email}>{u.email}</span>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap text-main tabular-nums-slashed">
                            {u.mobile || '—'}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap text-xs text-muted tabular-nums-slashed">
                            {u.lastLogin ? formatDateTime(u.lastLogin) : 'Never logged in'}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <Badge status={u.status} />
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-0.5">
                              <Button
                                size="xs"
                                variant="ghost"
                                className="!h-7 !w-7 !p-0"
                                icon={LuPencil}
                                aria-label="Edit user"
                                title="Edit"
                                onClick={() => openModal(u)}
                              />
                              <Button
                                size="xs"
                                variant="ghost"
                                className="!h-7 !w-7 !p-0"
                                icon={LuKeyRound}
                                aria-label="Reset password"
                                title="Reset password"
                                onClick={() => openResetModal(u)}
                              />
                              {u.id !== currentUser?.id && (
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  className="!h-7 !w-7 !p-0"
                                  icon={u.status === 'Active' ? LuBan : LuCircleCheck}
                                  aria-label={u.status === 'Active' ? 'Deactivate user' : 'Activate user'}
                                  title={u.status === 'Active' ? 'Deactivate' : 'Activate'}
                                  onClick={() => toggleStatus(u)}
                                />
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Add / Edit User Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit User' : 'Add New User'} size="md">
        <form onSubmit={handleSave} className="space-y-3">
          {err && (
            <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft p-2.5 text-xs text-danger" role="alert">
              <LuCircleAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{err}</span>
            </div>
          )}
          <Input
            label="Full Name"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            error={getFieldErr('name')}
          />
          <Input
            label="Email"
            required
            type="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            error={getFieldErr('email')}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Mobile"
              required
              inputMode="numeric"
              maxLength={10}
              placeholder="10-digit mobile (e.g. 9822000000)"
              value={form.mobile}
              onChange={(e) => setForm({ ...form, mobile: e.target.value.replace(/\D/g, '').slice(0, 10) })}
              error={getFieldErr('mobile')}
            />
            <Select
              label="Role"
              required
              value={form.roleCode}
              onChange={(e) => setForm({ ...form, roleCode: e.target.value })}
              options={ROLES.map((r) => ({ value: r.code, label: r.name }))}
              error={getFieldErr('roleCode')}
            />
          </div>
          <Input
            label="Job Title / Designation"
            value={form.designation}
            onChange={(e) => setForm({ ...form, designation: e.target.value })}
            error={getFieldErr('designation')}
          />
          {!editing && (
            <Input
              label="Initial Password (Optional)"
              type="password"
              placeholder="Minimum 8 characters"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              error={getFieldErr('password')}
            />
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save User
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset Password — ${resetTarget?.name || ''}`}
        size="sm"
      >
        <form onSubmit={handleAdminResetPassword} className="space-y-3">
          {resetErr && (
            <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger-soft p-2.5 text-xs text-danger" role="alert">
              <LuCircleAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{resetErr}</span>
            </div>
          )}
          <div className="relative">
            <Input
              label="New Password (Optional)"
              type={showResetPassword ? 'text' : 'password'}
              placeholder="Minimum 8 characters (leave blank to auto-generate)"
              value={resetPassValue}
              onChange={(e) => setResetPassValue(e.target.value)}
              className="pr-9"
            />
            <button
              type="button"
              onClick={() => setShowResetPassword((v) => !v)}
              aria-label={showResetPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-[30px] text-muted hover:text-main cursor-pointer"
            >
              {showResetPassword ? <LuEyeOff className="h-4 w-4" /> : <LuEye className="h-4 w-4" />}
            </button>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={resetSaving}>
              Reset Password
            </Button>
          </div>
        </form>
      </Modal>

      {/* Activate / Deactivate Confirmation Modal */}
      <Modal
        open={Boolean(statusTarget)}
        onClose={() => !statusSaving && setStatusTarget(null)}
        title={statusTarget?.status === 'Active' ? 'Deactivate User' : 'Activate User'}
        size="sm"
      >
        {statusTarget && (
          <div className="space-y-3 text-xs">
            <p className="text-main">
              {statusTarget.status === 'Active'
                ? `Are you sure you want to deactivate ${statusTarget.name}? They will no longer be able to log in.`
                : `Are you sure you want to activate ${statusTarget.name}? They will regain access to Mill ERP.`}
            </p>
            <div className="rounded-lg border border-border bg-surface-alt/50 p-2.5 space-y-0.5">
              <div className="font-semibold text-main">{statusTarget.name}</div>
              <div className="text-muted">
                {statusTarget.email} · {statusTarget.displayRole || statusTarget.roleCode}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setStatusTarget(null)} disabled={statusSaving}>
                Cancel
              </Button>
              <Button
                type="button"
                variant={statusTarget.status === 'Active' ? 'danger' : 'primary'}
                onClick={confirmToggleStatus}
                loading={statusSaving}
              >
                {statusTarget.status === 'Active' ? 'Deactivate' : 'Activate'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
