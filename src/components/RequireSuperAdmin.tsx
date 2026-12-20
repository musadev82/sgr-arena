import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function RequireSuperAdmin({ requirePasswordVerification = true }: { requirePasswordVerification?: boolean }) {
  const { loading, user, adminPasswordVerified } = useAuth();

  if (loading) return <div className="min-h-screen bg-slate-950" aria-busy="true" />;
  if (!user || user.app_metadata?.role !== 'super_admin') {
    return <Navigate to="/admin/login" replace />;
  }
  if (requirePasswordVerification && !adminPasswordVerified) {
    return <Navigate to="/admin/verify" replace />;
  }

  return <Outlet />;
}
