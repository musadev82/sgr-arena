import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function RequireSuperAdmin() {
  const { loading, user } = useAuth();

  if (loading) return <div className="min-h-screen bg-slate-950" aria-busy="true" />;
  if (!user || user.app_metadata?.role !== 'super_admin') {
    return <Navigate to="/admin/login" replace />;
  }

  return <Outlet />;
}
