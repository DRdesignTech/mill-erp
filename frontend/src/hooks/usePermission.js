import { useSelector } from 'react-redux';
import { hasPermission, hasAnyPermission } from '@/utils/permissions';

export function usePermission() {
  const currentUser = useSelector((state) => state.auth.currentUser);
  const rolePermissions = useSelector((state) => state.admin.rolePermissions);
  const roleCode = currentUser?.roleCode;

  return {
    roleCode,
    can: (permissionKey) => hasPermission(roleCode, permissionKey, rolePermissions),
    canAny: (keys) => hasAnyPermission(roleCode, keys, rolePermissions),
    isOwner: roleCode === 'OW',
  };
}
