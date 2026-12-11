import { useState, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuPlus, LuPencil, LuBan, LuCircleCheck } from 'react-icons/lu';
import { saveUserThunk, toggleUserStatusThunk } from '@/store/slices/adminSlice';
import { addActivityLog, pushToast } from '@/store/actions';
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

export default function UsersPage() {
  const dispatch = useDispatch();
  const users = useSelector((state) => state.admin.users);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const { filters, setFilter, setSort, resetFilters } = useTableFilters({ role: 'ALL', status: 'ALL', sortBy: 'name', sortDir: 'asc', pageSize: 12 });

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', mobile: '', roleCode: 'PE', designation: '', status: 'Active' });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = filters.q.toLowerCase();
    return users.filter((u) => {
      if (filters.role !== 'ALL' && u.roleCode !== filters.role) return false;
      if (filters.status !== 'ALL' && u.status !== filters.status) return false;
      if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [users, filters]);

  const openModal = (user = null) => {
    setErr('');
    if (user) {
      setEditing(user);
      setForm({ ...user });
    } else {
      setEditing(null);
      setForm({ name: '', email: '', mobile: '', roleCode: 'PE', designation: '', status: 'Active' });
    }
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setErr('');
    if (!form.name.trim() || !form.email.trim()) return setErr('Name and email are required.');
    if (!isValidMobile(form.mobile)) return setErr('Enter a valid 10-digit Indian mobile number.');
    setSaving(true);
    try {
      const saved = await dispatch(saveUserThunk(form)).unwrap();
      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Users',
          action: editing ? 'Updated' : 'Created',
          details: `${editing ? 'Updated' : 'Created'} user ${saved.name} (${saved.roleCode})`,
        })
      );
      dispatch(pushToast({ type: 'success', message: `User ${saved.name} saved.` }));
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (user) => {
    const next = user.status === 'Active' ? 'Inactive' : 'Active';
    await dispatch(toggleUserStatusThunk({ id: user.id, status: next })).unwrap();
    dispatch(
      addActivityLog({
        userId: currentUser?.id,
        userName: currentUser?.name,
        roleCode: currentUser?.roleCode,
        module: 'Users',
        action: next === 'Active' ? 'Activated' : 'Deactivated',
        details: `${next === 'Active' ? 'Activated' : 'Deactivated'} user ${user.name}`,
      })
    );
    dispatch(pushToast({ type: 'info', message: `${user.name} marked ${next}.` }));
  };

  const usrCol = (col) => alignCol(col, COMPACT_COL_OPTS);

  const columns = [
    usrCol({
      key: 'name',
      label: 'Name',
      sortable: true,
      render: (r) => <span className="font-bold text-main">{renderTruncated(r.name, 'max-w-[115px] xl:max-w-[175px] 2xl:max-w-[210px]')}</span>,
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
      exportValue: (r) => ROLES.find((x) => x.code === r.roleCode)?.name || r.roleCode,
      render: (r) => renderTruncated(ROLES.find((x) => x.code === r.roleCode)?.name || r.roleCode, 'max-w-[100px] xl:max-w-[145px]'),
    }),
    usrCol({
      key: 'lastLogin',
      label: 'Last Login',
      cellClassName: 'tabular-nums-slashed',
      render: (r) => formatDateTime(r.lastLogin),
    }),
    usrCol({ key: 'status', label: 'Status', render: (r) => <Badge status={r.status} className={COMPACT_BADGE} /> }),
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
        subtitle="Create, edit, and manage ERP employee access (default demo password: demo123)"
        actions={
          <Button icon={LuPlus} onClick={() => openModal(null)}>
            Add User
          </Button>
        }
      />

      <FilterBar
        searchValue={filters.q}
        onSearchChange={(v) => setFilter('q', v)}
        searchPlaceholder="Search name or email..."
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
          {err && <p className="text-xs text-danger">{err}</p>}
          <Input label="Full Name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Email" required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Mobile" required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
            <Select
              label="Role"
              required
              value={form.roleCode}
              onChange={(e) => setForm({ ...form, roleCode: e.target.value })}
              options={ROLES.map((r) => ({ value: r.code, label: `${r.name} (${r.code})` }))}
            />
          </div>
          <Input label="Designation" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Save User
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
