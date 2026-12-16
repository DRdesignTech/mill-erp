import { useState, useEffect, useMemo } from 'react';
import { useSelector, useDispatch } from 'react-redux';
import { LuSave, LuRefreshCw, LuCircleAlert, LuShieldAlert } from 'react-icons/lu';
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
                    return (
                      <label key={perm.id || perm.key} className="flex items-center justify-between gap-2 text-xs cursor-pointer py-1">
                        <span className="text-main font-mono">{perm.key}</span>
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
