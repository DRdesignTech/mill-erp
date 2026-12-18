import { useState, useMemo, useEffect } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuBan, LuCircleCheck, LuKeyRound, LuRefreshCw, LuCircleAlert, LuEye, LuEyeOff } from 'react-icons/lu';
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
import { alignCol, renderTruncated, COMPACT_BADGE, COMPACT_COL_OPTS } from '@/utils/tableColumns';
import { useTableFilters } from '@/hooks/useTableFilters';
import PageHeader from '@/components/shared/PageHeader';
import FilterBar from '@/components/shared/FilterBar';
import DataTable from '@/components/shared/DataTable';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';

function getUserStatus(u) {
  if (typeof u?.isActive === 'boolean') {
    return u.isActive ? 'Active' : 'Inactive';
  }
  return u?.status || 'Inactive';
}

export default function UsersPage() {
  const dispatch = useDispatch();
  const users = useSelector((state) => state.admin.users);
  const usersLoading = useSelector((state) => state.admin.usersLoading);
  const usersError = useSelector((state) => state.admin.usersError);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({
    role: 'ALL',
    status: 'ALL',
    sortBy: 'name',
    sortDir: 'asc',
    pageSize: 12,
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

  useEffect(() => {
    dispatch(fetchUsersThunk());
  }, [dispatch]);

  const normalizedUsers = useMemo(
    () =>
      users.map((u) => ({
        ...u,
        status: getUserStatus(u),
        lastLogin: u.lastLoginAt || u.lastLogin || null,
      })),
    [users],
  );

  const filtered = useMemo(() => {
    const q = filters.q.toLowerCase();
    return normalizedUsers.filter((u) => {
      if (filters.role !== 'ALL' && u.roleCode !== filters.role) return false;
      if (filters.status !== 'ALL' && u.status !== filters.status) return false;
      if (
        q &&
        !u.name?.toLowerCase().includes(q) &&
        !u.email?.toLowerCase().includes(q) &&
        !u.userCode?.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [normalizedUsers, filters]);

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
        roleCode: 'PE',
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

  const [statusTarget, setStatusTarget] = useState(null);
  const [statusSaving, setStatusSaving] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);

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

  const usrCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    usrCol({
      key: 'name',
      label: 'Name',
      sortable: true,
      render: (r) => (
        <span className="font-bold text-main">
          {renderTruncated(r.name, 'max-w-[115px] xl:max-w-[175px] 2xl:max-w-[210px]')}
        </span>
      ),
    }),
    usrCol({
      key: 'email',
      label: 'Email',
      sortable: true,
      render: (r) => renderTruncated(r.email, 'max-w-[130px] xl:max-w-[190px]'),
    }),
    usrCol({ key: 'mobile', label: 'Mobile', cellClassName: 'tabular-nums-slashed' }),
    usrCol({
      key: 'roleCode',
      label: 'Role',
      sortable: true,
      exportValue: (r) => r.roleName || ROLES.find((x) => x.code === r.roleCode)?.name || r.roleCode,
      render: (r) =>
        renderTruncated(
          r.roleName || ROLES.find((x) => x.code === r.roleCode)?.name || r.roleCode,
          'max-w-[100px] xl:max-w-[145px]',
        ),
    }),
    usrCol({
      key: 'lastLogin',
      label: 'Last Login',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDateTime(r.lastLogin),
    }),
    usrCol({
      key: 'status',
      label: 'Status',
      render: (r) => <Badge status={r.status} className={COMPACT_BADGE} />,
    }),
    usrCol({
      key: 'actions',
      label: 'Actions',
      align: 'right',
      noExport: true,
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-0.5">
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuPencil}
            aria-label="Edit user"
            title="Edit"
            onClick={() => openModal(r)}
          />
          <Button
            size="xs"
            variant="ghost"
            className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
            icon={LuKeyRound}
            aria-label="Reset password"
            title="Reset Password"
            onClick={() => openResetModal(r)}
          />
          {r.id !== currentUser?.id && (
            <Button
              size="xs"
              variant="ghost"
              className="!h-6 !w-6 !p-0 [&>svg]:h-3.5 [&>svg]:w-3.5"
              icon={r.status === 'Active' ? LuBan : LuCircleCheck}
              aria-label={r.status === 'Active' ? 'Deactivate user' : 'Activate user'}
              title={r.status === 'Active' ? 'Deactivate' : 'Activate'}
              onClick={() => toggleStatus(r)}
            />
          )}
        </div>
      ),
    }),
  ];

  return (
    <div>
      <PageHeader
        title="User Management"
        subtitle="Create, edit, and manage ERP employee access"
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              icon={LuRefreshCw}
              onClick={() => dispatch(fetchUsersThunk())}
              disabled={usersLoading}
            >
              Refresh
            </Button>
            <Button icon={LuPlus} onClick={() => openModal(null)}>
              Add User
            </Button>
          </div>
        }
      />

      {usersError && (
        <div
          className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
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

      <FilterBar
        searchValue={filters.q}
        onSearchChange={(v) => setFilter('q', v)}
        searchPlaceholder="Search name, email, or user code..."
        onReset={resetFilters}
      >
        <Select
          value={filters.role}
          onChange={(e) => setFilter('role', e.target.value)}
          options={[{ value: 'ALL', label: 'All Roles' }, ...ROLES.map((r) => ({ value: r.code, label: r.name }))]}
        />
        <Select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          options={[
            { value: 'ALL', label: 'All Status' },
            { value: 'Active', label: 'Active' },
            { value: 'Inactive', label: 'Inactive' },
          ]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={filtered}
        loading={usersLoading}
        sortBy={filters.sortBy}
        sortDir={filters.sortDir}
        onSort={setSort}
        page={filters.page}
        pageSize={filters.pageSize}
        onPageChange={(p) => setFilter('page', p)}
        onPageSizeChange={(size) => setFilter('pageSize', size)}
        pageSizeOptions={[8, 12, 20, 50]}
        alwaysShowPagination
        itemLabel="users"
        scrollClassName="overflow-x-auto"
        exportFileName="mill-erp-users"
      />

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
              options={ROLES.map((r) => ({ value: r.code, label: `${r.name} (${r.code})` }))}
              error={getFieldErr('roleCode')}
            />
          </div>
          <Input
            label="Designation"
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

      <Modal
        open={!!statusTarget}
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
              <div className="text-muted">{statusTarget.email} · {statusTarget.role}</div>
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
                You Sure
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
