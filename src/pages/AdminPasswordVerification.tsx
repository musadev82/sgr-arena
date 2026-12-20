import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getSupabaseClient } from '../lib/supabase';

export default function AdminPasswordVerification() {
  const navigate = useNavigate();
  const { user, markAdminPasswordVerified, clearAdminPasswordVerification } = useAuth();
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    clearAdminPasswordVerification();
  }, [clearAdminPasswordVerification]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const submittedPassword = password;
    setPassword('');
    setError('');

    const email = user?.email?.trim();
    if (!email || user?.app_metadata?.role !== 'super_admin') {
      setError('Unable to verify this Super Admin account. Please sign in again.');
      return;
    }

    setLoading(true);
    clearAdminPasswordVerification();
    try {
      const { data, error: verificationError } = await getSupabaseClient().auth.signInWithPassword({
        email,
        password: submittedPassword,
      });
      if (verificationError) {
        setError('Incorrect password. Please try again.');
        return;
      }
      if (data.user.id !== user.id || data.user.app_metadata?.role !== 'super_admin') {
        setError('Super Admin access could not be verified for this account.');
        return;
      }

      markAdminPasswordVerified(data.user.id);
      navigate('/admin', { replace: true });
    } catch {
      setError('Password verification failed. Please try again.');
    } finally {
      setLoading(false);
      setPassword('');
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-7 shadow-2xl">
        <div className="mb-7">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3 5 6v5c0 4.5 2.8 7.8 7 10 4.2-2.2 7-5.5 7-10V6l-7-3Z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="m9 12 2 2 4-4" />
            </svg>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">SGR Arena · Restricted</p>
          <h1 className="mt-2 font-display text-2xl font-bold text-white">Verify your identity</h1>
          <p className="mt-1 text-sm text-slate-400">Enter your current account password to continue to the Admin Panel.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-300">Account</span>
            <p className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-300">{user?.email}</p>
          </div>
          <div>
            <label htmlFor="admin-verify-password" className="mb-1.5 block text-xs font-medium text-slate-300">Current password</label>
            <input
              id="admin-verify-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={event => setPassword(event.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-violet-400"
            />
          </div>
          {error && <p role="alert" className="rounded-lg border border-rose-400/20 bg-rose-400/10 p-3 text-xs text-rose-300">{error}</p>}
          <button type="submit" disabled={loading || !user?.email} className="w-full rounded-lg bg-violet-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-400 disabled:opacity-60">
            {loading ? 'Verifying…' : 'Verify and continue'}
          </button>
          <Link to="/" className="block text-center text-xs font-medium text-slate-400 hover:text-white">Cancel and return to SGR Arena</Link>
        </form>
      </div>
    </div>
  );
}
