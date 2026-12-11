import { useSelector } from 'react-redux';
import { Navigate, useLocation } from 'react-router';
import { usePermission } from '@/hooks/usePermission';

export default function ProtectedRoute({ permission, permissionsAny, children }) {
  const currentUser = useSelector((state) => state.auth.currentUser);
  const sessionExpired = useSelector((state) => state.auth.sessionExpired);
  const location = useLocation();
  const { can, canAny } = usePermission();

  if (!currentUser) {
    if (sessionExpired) return <Navigate to="/session-expired" replace />;
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (permission && !can(permission)) {
    return <Navigate to="/403" replace />;
  }

  if (permissionsAny && !canAny(permissionsAny)) {
    return <Navigate to="/403" replace />;
  }

  return children;
}
