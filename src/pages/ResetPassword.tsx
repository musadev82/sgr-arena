import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getSupabaseClient } from '../lib/supabase';

export default function ResetPassword() {
  const navigate = useNavigate();
  const { session, loading, passwordRecovery } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError('');

    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!session) {
      setError('Your recovery session has expired. Request a new password recovery link.');
      return;
    }

    setSaving(true);
    try {
      const client = getSupabaseClient();
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) throw updateError;

      let signOutWarning = '';
      try {
        const { error: signOutError } = await client.auth.signOut({ scope: 'local' });
        if (signOutError) signOutWarning = `Password updated, but automatic sign-out failed: ${signOutError.message}`;
      } catch (signOutError) {
        signOutWarning = `Password updated, but automatic sign-out failed: ${signOutError instanceof Error ? signOutError.message : 'Please sign out manually.'}`;
      }

      navigate('/login', {
        replace: true,
        state: { passwordResetSuccess: true, signOutWarning },
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to update your password.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="min-h-[55vh]" aria-busy="true" />;
  }

  if (!session) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-sm rounded-xl border border-edge bg-surface p-6 text-center">
          <h1 className="font-display text-xl font-bold text-ink">Recovery link unavailable</h1>
          <p className="mt-2 text-sm text-muted">
            {passwordRecovery
              ? 'Your recovery session could not be loaded.'
              : 'This link may have expired or already been used. Request a new recovery link to continue.'}
          </p>
          <Link to="/login" className="mt-5 inline-flex rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white">
            Return to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center mx-auto mb-3">
            <span className="text-white text-sm font-bold font-display">SGR</span>
          </div>
          <h1 className="font-display text-xl font-bold text-ink">Choose a new password</h1>
          <p className="text-sm text-muted mt-1">Enter and confirm your new password below.</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-edge bg-surface p-6">
          {error && <p role="alert" className="rounded-lg bg-danger/5 p-3 text-xs text-danger">{error}</p>}
          <div>
            <label htmlFor="new-password" className="mb-1 block text-xs font-medium text-ink">New password</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={event => setPassword(event.target.value)}
              placeholder="At least 8 characters"
              className="w-full rounded-lg border border-edge bg-bg px-3 py-2.5 text-sm transition-colors focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="confirm-password" className="mb-1 block text-xs font-medium text-ink">Confirm new password</label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmPassword}
              onChange={event => setConfirmPassword(event.target.value)}
              placeholder="Re-enter your new password"
              className="w-full rounded-lg border border-edge bg-bg px-3 py-2.5 text-sm transition-colors focus:border-primary focus:outline-none"
            />
          </div>
          <button type="submit" disabled={saving} className="w-full rounded-lg bg-primary py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:opacity-60">
            {saving ? 'Updating password…' : 'Update password'}
          </button>
        </form>
      </div>
    </div>
  );
}
