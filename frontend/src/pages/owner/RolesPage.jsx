import { useState } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuSave, LuRotateCcw } from 'react-icons/lu';
import { ROLES } from '@/utils/constants';
import { PERMISSION_MODULES, DEFAULT_ROLE_PERMISSIONS } from '@/utils/permissions';
import { saveRolePermissionsThunk } from '@/store/slices/adminSlice';
import { addActivityLog, pushToast } from '@/store/actions';
import PageHeader from '@/components/shared/PageHeader';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';

export default function RolesPage() {
  const dispatch = useDispatch();
  const rolePermissions = useSelector((state) => state.admin.rolePermissions);
  const currentUser = useSelector((state) => state.auth.currentUser);
  const [selectedRole, setSelectedRole] = useState('PM');
  const [draft, setDraft] = useState(() => ({ ...rolePermissions }));
  const [saving, setSaving] = useState(false);

  const permsForRole = draft[selectedRole] || [];

  const togglePerm = (perm) => {
    if (selectedRole === 'OW') return; // Owner retains full access
    const exists = permsForRole.includes(perm);
    const next = exists ? permsForRole.filter((p) => p !== perm) : [...permsForRole, perm];
    setDraft({ ...draft, [selectedRole]: next });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await dispatch(saveRolePermissionsThunk({ roleCode: selectedRole, permissions: permsForRole })).unwrap();
      dispatch(
        addActivityLog({
          userId: currentUser?.id,
          userName: currentUser?.name,
          roleCode: currentUser?.roleCode,
          module: 'Roles',
          action: 'Updated',
          details: `Updated permissions for role ${selectedRole} (${permsForRole.length} keys enabled)`,
        })
      );
      dispatch(pushToast({ type: 'success', message: `Permissions saved for ${selectedRole}. Changes apply immediately.` }));
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    const def = DEFAULT_ROLE_PERMISSIONS[selectedRole] || [];
    setDraft({ ...draft, [selectedRole]: [...def] });
    await dispatch(saveRolePermissionsThunk({ roleCode: selectedRole, permissions: def })).unwrap();
    dispatch(pushToast({ type: 'info', message: `Reset ${selectedRole} permissions to default matrix.` }));
  };

  return (
    <div>
      <PageHeader
        title="Roles & Permissions Matrix"
        subtitle="Configure module and action keys per role. Changes take effect immediately across menus, routes, and buttons."
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" icon={LuRotateCcw} onClick={handleResetDefaults}>
              Reset Role Default
            </Button>
            <Button size="sm" icon={LuSave} loading={saving} onClick={handleSave} disabled={selectedRole === 'OW'}>
              Save Permissions
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 mb-4">
        {ROLES.map((r) => (
          <button
            key={r.code}
            type="button"
            onClick={() => setSelectedRole(r.code)}
            className={`rounded-lg border px-3 py-2 text-xs font-heading-strict cursor-pointer transition-colors ${
              selectedRole === r.code
                ? 'bg-secondary text-secondary-fg border-secondary font-bold'
                : 'bg-surface text-main border-border hover:bg-surface-alt'
            }`}
          >
            {r.name} ({r.code})
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {PERMISSION_MODULES.map((mod) => (
          <Card key={mod.key} title={mod.label}>
            <div className="space-y-2">
              {mod.permissions.map((perm) => {
                const checked = permsForRole.includes(perm);
                return (
                  <label key={perm} className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1">
                    <span className="text-main font-mono">{perm}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={selectedRole === 'OW'}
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
    </div>
  );
}
