import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function RequireAuth() {
  const { loading, user, registrationStatus, registrationLoading, registrationError, signOut } = useAuth();
  const location = useLocation();

  if (loading || registrationLoading) {
    return <div className="min-h-[50vh]" aria-busy="true" />;
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }

  if (registrationError) {
    return (
      <div className="mx-auto my-16 max-w-xl rounded-xl border border-danger/20 bg-surface p-6 text-center">
        <h1 className="font-display text-lg font-bold text-ink">Unable to verify your account</h1>
        <p className="mt-2 text-sm text-muted">{registrationError}</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">Try again</button>
      </div>
    );
  }

  if (registrationStatus === 'removed') {
    return (
      <div className="mx-auto my-16 max-w-xl rounded-xl border border-danger/20 bg-surface p-6 text-center">
        <h1 className="font-display text-lg font-bold text-ink">Account deactivated</h1>
        <p className="mt-2 text-sm text-muted">
          Your account has been deactivated by an administrator. You no longer have access to protected SGR Arena features.
        </p>
        <button
          type="button"
          onClick={() => void signOut().then(() => window.location.assign('/login'))}
          className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white"
        >
          Sign out
        </button>
      </div>
    );
  }

  if (registrationStatus === 'pending' || registrationStatus === 'rejected') {
    return <Navigate to="/account-status" replace state={{ from: `${location.pathname}${location.search}` }} />;
  }

  return <Outlet />;
}
