import { useSelector } from 'react-redux';
import { hasPermission, hasAnyPermission } from '@/utils/permissions';

export function usePermission() {
  const currentUser = useSelector((state) => state.auth.currentUser);
  const authPermissions = useSelector((state) => state.auth.permissions);
  const rolePermissions = useSelector((state) => state.admin.rolePermissions);
  const roleCode = currentUser?.roleCode;
  const hasBackendPerms = Array.isArray(authPermissions) && authPermissions.length > 0;

  return {
    roleCode,
    can: (permissionKey) =>
      hasBackendPerms
        ? authPermissions.includes(permissionKey)
        : hasPermission(roleCode, permissionKey, rolePermissions),
    canAny: (keys = []) =>
      hasBackendPerms
        ? keys.some((key) => authPermissions.includes(key))
        : hasAnyPermission(roleCode, keys, rolePermissions),
    isOwner: roleCode === 'OW',
  };
}
