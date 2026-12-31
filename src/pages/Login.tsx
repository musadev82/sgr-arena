import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getSupabaseClient } from '../lib/supabase';
import { getAuthErrorMessage, getRegistrationStatus, resendVerificationEmail } from '../lib/registrations';

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '', remember: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [forgotPassword, setForgotPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [recoverySent, setRecoverySent] = useState(false);
  const [needsVerificationResend, setNeedsVerificationResend] = useState(false);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendStatus, setResendStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const locationState = location.state as { from?: string; passwordResetSuccess?: boolean; signOutWarning?: string } | null;

  function validate() {
    const errs: Record<string, string> = {};
    if (!form.email) errs.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(form.email)) errs.email = 'Enter a valid email address';
    if (!form.password) errs.password = 'Password is required';
    else if (form.password.length < 6) errs.password = 'Password must be at least 6 characters';
    return errs;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length) { setErrors(errs); return; }
    setLoading(true);
    setErrors({});
    setNeedsVerificationResend(false);
    setResendStatus(null);

    let error: unknown = null;

    try {
      const client = getSupabaseClient();
      const signOutResponse = await client.auth.signOut();

      if (signOutResponse.error) {
        throw signOutResponse.error;
      }

      const { data, error: authError } = await client.auth.signInWithPassword({
        email: form.email.trim(),
        password: form.password,
      });
      if (authError) {
        error = authError;
      } else if (!data.session) {
        error = new Error('No authenticated session was returned.');
      } else {
        const regStatus = await getRegistrationStatus(data.session.user.id);
        if (regStatus === 'removed') {
          await client.auth.signOut();
          error = new Error('This account has been deactivated by an administrator. Contact SGR Arena support if you believe this is a mistake.');
        }
      }
    } catch (requestError) {
      error = requestError instanceof Error ? requestError : new Error('Unable to sign in right now.');
    }

    if (error) {
      setLoading(false);
      const rawMessage = error instanceof Error ? error.message : '';
      if (/email not confirmed/i.test(rawMessage)) {
        setNeedsVerificationResend(true);
      }
      setErrors({ form: getAuthErrorMessage(error, 'Unable to sign in right now.') });
      return;
    }

    setSuccess(true);
    const from = locationState?.from;
    navigate(from || '/profile', { replace: true });
  }

  async function handleResendVerification() {
    const email = form.email.trim();
    if (!email || !/\S+@\S+\.\S+/.test(email)) {
      setResendStatus({ type: 'error', message: 'Enter a valid email address above first.' });
      return;
    }
    setResendLoading(true);
    setResendStatus(null);
    try {
      await resendVerificationEmail(email);
      setResendStatus({ type: 'success', message: `Verification email requested for ${email}. Check your inbox and spam folder.` });
    } catch (requestError) {
      setResendStatus({ type: 'error', message: getAuthErrorMessage(requestError, 'Unable to resend the verification email right now.') });
    } finally {
      setResendLoading(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    const email = resetEmail.trim();
    if (!email) {
      setRecoveryError('Email is required.');
      return;
    }
    if (!/\S+@\S+\.\S+/.test(email)) {
      setRecoveryError('Enter a valid email address.');
      return;
    }

    setRecoveryLoading(true);
    setRecoveryError('');
    try {
      const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) throw error;
      setRecoverySent(true);
    } catch (requestError) {
      setRecoveryError(requestError instanceof Error ? requestError.message : 'Unable to send a password recovery email.');
    } finally {
      setRecoveryLoading(false);
    }
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center mx-auto mb-3">
            <span className="text-white text-sm font-bold font-display">SGR</span>
          </div>
          <h1 className="font-display text-xl font-bold text-ink">Welcome back</h1>
          <p className="text-sm text-muted mt-1">Sign in to your SGR Arena account</p>
        </div>

        <div className="bg-surface rounded-xl border border-edge p-6">
          {locationState?.passwordResetSuccess && (
            <p role="status" className="mb-4 rounded-lg bg-success-light p-3 text-xs text-success">
              Your password was updated. Sign in with your new password.
              {locationState.signOutWarning && <span className="mt-1 block">{locationState.signOutWarning}</span>}
            </p>
          )}
          {success ? (
            <div className="text-center py-4">
              <div className="w-12 h-12 bg-success-light rounded-full flex items-center justify-center mx-auto mb-3">
                <svg className="w-6 h-6 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
              </div>
              <p className="text-sm font-semibold text-ink">Signed in successfully!</p>
              <p className="text-xs text-muted mt-1">Taking you back to where you left off...</p>
            </div>
          ) : forgotPassword ? (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-ink">Reset your password</h2>
                <p className="mt-1 text-xs text-muted">Enter your account email and we’ll send you a secure recovery link.</p>
              </div>
              {recoveryError && <p className="text-xs text-danger" role="alert">{recoveryError}</p>}
              {recoverySent ? (
                <div role="status" className="rounded-lg bg-success-light p-3 text-xs text-success">
                  If an account exists for that email, a password recovery link has been sent. Check your inbox.
                </div>
              ) : (
                <>
                  <div>
                    <label htmlFor="recovery-email" className="text-xs font-medium text-ink mb-1 block">Email address</label>
                    <input
                      id="recovery-email"
                      type="email"
                      autoComplete="email"
                      value={resetEmail}
                      onChange={event => { setResetEmail(event.target.value); setRecoveryError(''); }}
                      placeholder="you@example.com"
                      className="w-full px-3 py-2.5 text-sm border border-edge rounded-lg bg-bg focus:outline-none focus:border-primary transition-colors"
                    />
                  </div>
                  <button type="submit" disabled={recoveryLoading} className="w-full py-2.5 bg-primary text-white text-sm font-semibold rounded-lg hover:bg-primary-dark transition-colors disabled:opacity-60">
                    {recoveryLoading ? 'Sending link…' : 'Send recovery link'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => { setForgotPassword(false); setRecoveryError(''); setRecoverySent(false); }}
                className="w-full text-xs font-medium text-primary hover:underline"
              >
                Back to sign in
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {errors.form && (
                <div role="alert" className="rounded-lg border border-danger/20 bg-danger/5 p-3 text-xs text-danger space-y-2">
                  <p>{errors.form}</p>
                  {needsVerificationResend && (
                    <button
                      type="button"
                      disabled={resendLoading}
                      onClick={() => void handleResendVerification()}
                      className="font-semibold text-primary hover:underline disabled:opacity-60"
                    >
                      {resendLoading ? 'Sending…' : 'Resend verification email'}
                    </button>
                  )}
                  {resendStatus && (
                    <p className={resendStatus.type === 'error' ? 'text-danger' : 'text-success'}>
                      {resendStatus.message}
                    </p>
                  )}
                </div>
              )}
              <div>
                <label className="text-xs font-medium text-ink mb-1 block">Email address</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={e => { setForm(f => ({ ...f, email: e.target.value })); setErrors(er => ({ ...er, email: '' })); }}
                  placeholder="you@example.com"
                  className={`w-full px-3 py-2.5 text-sm border rounded-lg bg-bg focus:outline-none focus:border-primary transition-colors ${errors.email ? 'border-danger' : 'border-edge'}`}
                />
                {errors.email && <p className="text-xs text-danger mt-1">{errors.email}</p>}
              </div>
              <div>
                <label className="text-xs font-medium text-ink mb-1 block">Password</label>
                <input
                  type="password"
                  value={form.password}
                  onChange={e => { setForm(f => ({ ...f, password: e.target.value })); setErrors(er => ({ ...er, password: '' })); }}
                  placeholder="••••••••"
                  className={`w-full px-3 py-2.5 text-sm border rounded-lg bg-bg focus:outline-none focus:border-primary transition-colors ${errors.password ? 'border-danger' : 'border-edge'}`}
                />
                {errors.password && <p className="text-xs text-danger mt-1">{errors.password}</p>}
              </div>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs text-muted cursor-pointer">
                  <input type="checkbox" checked={form.remember} onChange={e => setForm(f => ({ ...f, remember: e.target.checked }))} className="accent-primary" />
                  Remember me
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(form.email);
                    setRecoveryError('');
                    setRecoverySent(false);
                    setForgotPassword(true);
                  }}
                  className="text-xs text-primary hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <button type="submit" disabled={loading} className="w-full py-2.5 bg-primary text-white text-sm font-semibold rounded-lg hover:bg-primary-dark transition-colors disabled:opacity-60 flex items-center justify-center gap-2">
                {loading ? <><span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Signing in...</> : 'Sign In'}
              </button>
            </form>
          )}
        </div>

        <p className="text-center text-sm text-muted mt-4">
          Don't have an account?{' '}
          <Link to="/register" state={location.state} className="text-primary hover:underline font-medium">Create account</Link>
        </p>
      </div>
    </div>
  );
}
