import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getSupabaseClient } from '../lib/supabase';
import {
  getAuthErrorMessage,
  resendVerificationEmail,
  uploadRegistrationProof,
  type RegistrationType,
} from '../lib/registrations';

export default function Register() {
  const navigate = useNavigate();
  const location = useLocation();
  const [accountType, setAccountType] = useState<RegistrationType | null>(null);
  const [showRegistrationForm, setShowRegistrationForm] = useState(false);
  const [form, setForm] = useState({ businessName: '', email: '', password: '', confirm: '', businessInformation: '' });
  const [proof, setProof] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [successDestination, setSuccessDestination] = useState('/login');
  const [signupEmail, setSignupEmail] = useState('');
  const [resendLoading, setResendLoading] = useState(false);
  const [resendStatus, setResendStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  function validate() {
    const errs: Record<string, string> = {};
    if (!accountType) errs.type = 'Choose an account type to continue.';
    if (!form.email) errs.email = 'Email is required';
    else if (!/\S+@\S+\.\S+/.test(form.email)) errs.email = 'Enter a valid email address';
    if (!form.password) errs.password = 'Password is required';
    else if (form.password.length < 8) errs.password = 'Password must be at least 8 characters';
    if (!form.confirm) errs.confirm = 'Please confirm your password';
    else if (form.password !== form.confirm) errs.confirm = 'Passwords do not match';

    if (accountType === 'business') {
      if (!form.businessName.trim()) errs.businessName = 'Business name is required.';
      if (!form.businessInformation.trim()) errs.businessInformation = 'Business information is required.';
      if (!proof) errs.proof = 'Upload your payment transaction screenshot.';
      else if (!['image/jpeg', 'image/png', 'image/webp'].includes(proof.type)) {
        errs.proof = 'Upload a JPG, PNG, or WebP image';
      } else if (proof.size > 5 * 1024 * 1024) {
        errs.proof = 'The screenshot must be 5 MB or smaller';
      }
    }
    return errs;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const errs = validate();
    if (Object.keys(errs).length) { setErrors(errs); return; }
    setLoading(true);
    setErrors({});

    let data: { user: { id: string; identities?: unknown[] } | null; session: { user: { id: string } } | null } = { user: null, session: null };
    let error: unknown = null;
    const trimmedEmail = form.email.trim();

    try {
      if (!accountType) throw new Error('Choose an account type to continue.');
      const response = await getSupabaseClient().auth.signUp({
        email: trimmedEmail,
        password: form.password,
        options: {
          emailRedirectTo: `${window.location.origin}/account-status`,
          data: {
            registration_type: accountType,
            ...(accountType === 'business'
              ? {
                  business_name: form.businessName.trim(),
                  business_information: form.businessInformation.trim(),
                }
              : {}),
          },
        },
      });
      data = response.data;
      error = response.error;
    } catch (requestError) {
      error = requestError instanceof Error ? requestError : new Error('Unable to create your account right now.');
    }

    if (error) {
      setLoading(false);
      setErrors({ form: getAuthErrorMessage(error, 'Unable to create your account right now.') });
      setForm(current => ({ ...current, password: '', confirm: '' }));
      return;
    }

    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      setLoading(false);
      setSignupEmail(trimmedEmail);
      setErrors({
        form: 'An account with this email already exists. Try signing in instead.',
      });
      setForm(current => ({ ...current, password: '', confirm: '' }));
      return;
    }

    if (data.session) {
      try {
        if (accountType === 'business' && proof) {
          await uploadRegistrationProof(data.session.user.id, proof);
        }
      } catch (requestError) {
        setLoading(false);
        setSuccessDestination('/account-status');
        setSuccessMessage(`Your account was created, but the screenshot upload failed: ${requestError instanceof Error ? requestError.message : 'Please try again.'}`);
        setForm(current => ({ ...current, password: '', confirm: '' }));
        setSuccess(true);
        return;
      }
      setForm(current => ({ ...current, password: '', confirm: '' }));
      navigate(accountType === 'personal' ? '/profile' : '/account-status', { replace: true });
      return;
    }

    setLoading(false);
    setSignupEmail(trimmedEmail);
    setResendStatus(null);
    setForm(current => ({ ...current, password: '', confirm: '' }));
    setSuccessMessage(accountType === 'business'
      ? 'Your business account was created, but Supabase Auth still has "Confirm email" enabled so a session was not started yet. Disable "Confirm email" in Supabase Authentication settings for instant registration without email confirmation.'
      : 'Your personal account was created, but Supabase Auth still has "Confirm email" enabled so a session was not started yet. Disable "Confirm email" in Supabase Authentication settings for instant activation without email confirmation.');
    setSuccess(true);
  }

  async function handleResendVerification() {
    const emailToResend = (signupEmail || form.email).trim();
    if (!emailToResend) {
      setResendStatus({ type: 'error', message: 'Enter your email address first.' });
      return;
    }
    setResendLoading(true);
    setResendStatus(null);
    try {
      await resendVerificationEmail(emailToResend);
      setResendStatus({ type: 'success', message: `Verification email requested for ${emailToResend}. Check your inbox and spam folder.` });
    } catch (requestError) {
      setResendStatus({ type: 'error', message: getAuthErrorMessage(requestError, 'Unable to resend the verification email right now.') });
    } finally {
      setResendLoading(false);
    }
  }

  const fields = accountType === 'business' ? [
    { key: 'businessName', label: 'Business name', type: 'text', placeholder: 'Your business or brand name' },
    { key: 'email', label: 'Email address', type: 'email', placeholder: 'you@example.com' },
    { key: 'password', label: 'Password', type: 'password', placeholder: 'Min. 8 characters' },
    { key: 'confirm', label: 'Confirm Password', type: 'password', placeholder: 'Repeat your password' },
  ] as const : [
    { key: 'email', label: 'Email address', type: 'email', placeholder: 'you@example.com' },
    { key: 'password', label: 'Password', type: 'password', placeholder: 'Min. 8 characters' },
    { key: 'confirm', label: 'Confirm Password', type: 'password', placeholder: 'Repeat your password' },
  ] as const;

  const pwStrength = form.password.length === 0 ? 0 : form.password.length < 6 ? 1 : form.password.length < 10 ? 2 : 3;
  const strengthLabels = ['', 'Weak', 'Fair', 'Strong'];
  const strengthColors = ['', 'bg-danger', 'bg-warning', 'bg-success'];

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm">
        <div className="text-center mb-6">
          <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center mx-auto mb-3">
            <span className="text-white text-sm font-bold font-display">SGR</span>
          </div>
          <h1 className="font-display text-xl font-bold text-ink">Create your account</h1>
          <p className="text-sm text-muted mt-1">Join the SGR Arena community</p>
        </div>

        <div className="bg-surface rounded-xl border border-edge p-6">
          {success ? (
            <div className="text-center py-4">
              <div className="w-12 h-12 bg-success-light rounded-full flex items-center justify-center mx-auto mb-3">
                <svg className="w-6 h-6 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
              </div>
              <p className="text-sm font-semibold text-ink">Account created!</p>
              <p className="text-xs text-muted mt-1">{successMessage}</p>
              {successDestination === '/login' && (
                <div className="mt-4 space-y-2">
                  <button
                    type="button"
                    disabled={resendLoading}
                    onClick={() => void handleResendVerification()}
                    className="w-full rounded-lg border border-edge bg-bg px-3 py-2 text-xs font-semibold text-ink hover:border-primary hover:text-primary transition-colors disabled:opacity-60"
                  >
                    {resendLoading ? 'Sending…' : 'Resend verification email'}
                  </button>
                  {resendStatus && (
                    <p
                      role={resendStatus.type === 'error' ? 'alert' : 'status'}
                      className={`rounded-lg p-2.5 text-xs ${resendStatus.type === 'error' ? 'border border-danger/20 bg-danger/5 text-danger' : 'bg-success-light text-success'}`}
                    >
                      {resendStatus.message}
                    </p>
                  )}
                </div>
              )}
              <Link to={successDestination} className="inline-block mt-4 text-sm font-semibold text-primary hover:underline">{successDestination === '/login' ? 'Sign in to finish registration' : 'Continue to account status'}</Link>
            </div>
          ) : !showRegistrationForm ? (
            <div className="space-y-4">
              <p className="text-sm text-muted">Choose the account type that best describes how you’ll use SGR Arena.</p>
              <div role="group" aria-label="Choose an account type" className="space-y-3">
                {([
                  {
                    type: 'personal',
                    title: 'Personal Account',
                    description: 'For readers, reviewers, and community members. Activated immediately with no payment or email confirmation required.',
                  },
                  {
                    type: 'business',
                    title: 'Business & Advertising Account',
                    description: 'For businesses interested in advertising and affiliate opportunities. Upload payment proof for Super Admin approval.',
                  },
                ] as const).map(option => {
                  const selected = accountType === option.type;
                  return (
                    <button
                      key={option.type}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => { setAccountType(option.type); setErrors({}); }}
                      className={`group flex min-h-28 w-full cursor-pointer items-center justify-between gap-4 rounded-2xl border p-4 text-left shadow-sm transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:p-5 ${
                        selected
                          ? 'border-primary bg-primary-light shadow-md ring-1 ring-primary/20'
                          : 'border-edge bg-bg hover:border-primary/60'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className={`block font-display text-base font-semibold ${selected ? 'text-primary' : 'text-ink'}`}>{option.title}</span>
                        <span className="mt-1 block text-xs leading-5 text-muted">{option.description}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-3">
                        <span
                          aria-hidden="true"
                          className={`flex h-6 w-6 items-center justify-center rounded-full border transition-colors ${
                            selected ? 'border-primary bg-primary text-white' : 'border-edge-dark bg-surface text-transparent group-hover:border-primary/60'
                          }`}
                        >
                          {selected && (
                            <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none">
                              <path d="m3.5 8 3 3 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          )}
                        </span>
                        <svg aria-hidden="true" className={`h-4 w-4 transition-transform group-hover:translate-x-0.5 ${selected ? 'text-primary' : 'text-muted'}`} viewBox="0 0 20 20" fill="none">
                          <path d="M4 10h12m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    </button>
                  );
                })}
              </div>
              {errors.type && <p role="alert" className="text-xs text-danger">{errors.type}</p>}
              <button
                type="button"
                disabled={!accountType}
                onClick={() => setShowRegistrationForm(true)}
                className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                Continue
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  setAccountType(null);
                  setShowRegistrationForm(false);
                  setProof(null);
                  setForm(current => ({ ...current, businessName: '', businessInformation: '', password: '', confirm: '' }));
                  setErrors({});
                }}
                className="text-xs font-semibold text-primary hover:underline"
              >
                ← Change account type
              </button>
              <p className="rounded-lg border border-primary/20 bg-primary-light p-3 text-xs text-primary">
                {accountType === 'personal'
                  ? 'No email confirmation required. Your Personal Account will be activated immediately.'
                  : 'Upload your EasyPaisa payment screenshot. Your Business Account will be activated after Super Admin approval.'}
              </p>
              {errors.form && (
                <div role="alert" className="rounded-lg border border-danger/20 bg-danger/5 p-3 text-xs text-danger space-y-2">
                  <p>{errors.form}</p>
                  {signupEmail && (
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
              {fields.map(field => (
                <div key={field.key}>
                  <label htmlFor={`register-${field.key}`} className="text-xs font-medium text-ink mb-1 block">{field.label}</label>
                  <input
                    id={`register-${field.key}`}
                    type={field.type}
                    autoComplete={field.key === 'email' ? 'email' : field.key === 'password' || field.key === 'confirm' ? 'new-password' : 'organization'}
                    required
                    value={form[field.key]}
                    onChange={e => { setForm(f => ({ ...f, [field.key]: e.target.value })); setErrors(er => ({ ...er, [field.key]: '' })); }}
                    placeholder={field.placeholder}
                    className={`w-full px-3 py-2.5 text-sm border rounded-lg bg-bg focus:outline-none focus:border-primary transition-colors ${errors[field.key] ? 'border-danger' : 'border-edge'}`}
                  />
                  {field.key === 'password' && form.password.length > 0 && (
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="flex gap-1 flex-1">
                        {[1, 2, 3].map(i => (
                          <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${i <= pwStrength ? strengthColors[pwStrength] : 'bg-edge'}`} />
                        ))}
                      </div>
                      <span className={`text-[10px] font-medium ${pwStrength === 1 ? 'text-danger' : pwStrength === 2 ? 'text-warning' : 'text-success'}`}>{strengthLabels[pwStrength]}</span>
                    </div>
                  )}
                  {errors[field.key] && <p className="text-xs text-danger mt-1">{errors[field.key]}</p>}
                </div>
              ))}
              {accountType === 'business' && (
                <>
                  <div>
                    <label htmlFor="business-information" className="text-xs font-medium text-ink mb-1 block">Business information</label>
                    <textarea
                      id="business-information"
                      required
                      rows={4}
                      value={form.businessInformation}
                      onChange={event => { setForm(current => ({ ...current, businessInformation: event.target.value })); setErrors(current => ({ ...current, businessInformation: '' })); }}
                      placeholder="Describe your business, products, and advertising interests."
                      className={`w-full px-3 py-2.5 text-sm border rounded-lg bg-bg focus:outline-none focus:border-primary transition-colors ${errors.businessInformation ? 'border-danger' : 'border-edge'}`}
                    />
                    {errors.businessInformation && <p className="text-xs text-danger mt-1">{errors.businessInformation}</p>}
                  </div>
                  <div className="rounded-lg border border-primary/20 bg-primary-light p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">EasyPaisa payment account</p>
                    <p className="mt-1 text-sm font-bold text-ink">+92334-5729722</p>
                    <p className="mt-1 text-xs text-muted">Complete your payment and upload the transaction screenshot below.</p>
                  </div>
                  <div className="rounded-lg border border-primary/20 bg-primary-light p-3">
                    <p className="text-xs font-semibold text-ink">
                      Initial Registration Payment: <span className="font-bold text-primary">Rs. 300</span>
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted">
                      A one-time initial payment of Rs. 300 is required to register your Business Account. Please complete the payment and upload a clear screenshot of the transaction below for verification.
                    </p>
                  </div>
                  <div>
                    <label htmlFor="payment-proof" className="text-xs font-medium text-ink mb-1 block">Required transaction screenshot</label>
                    <input
                      id="payment-proof"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      required
                      onChange={event => {
                        setProof(event.target.files?.[0] ?? null);
                        setErrors(current => ({ ...current, proof: '' }));
                      }}
                      className={`w-full px-3 py-2 text-xs border rounded-lg bg-bg file:mr-3 file:rounded-md file:border-0 file:bg-primary-light file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary ${errors.proof ? 'border-danger' : 'border-edge'}`}
                    />
                    <p className="mt-1 text-[11px] text-muted">JPG, PNG, or WebP; maximum 5 MB. It is only accessible to you and the review team.</p>
                    {proof && <p className="mt-1 text-xs text-muted">{proof.name}</p>}
                    {errors.proof && <p className="text-xs text-danger mt-1">{errors.proof}</p>}
                  </div>
                </>
              )}
              <button type="submit" disabled={loading} className="w-full py-2.5 bg-primary text-white text-sm font-semibold rounded-lg hover:bg-primary-dark transition-colors disabled:opacity-60 flex items-center justify-center gap-2">
                {loading ? <><span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />Creating account...</> : 'Create Account'}
              </button>
            </form>
          )}
        </div>

        <p className="text-center text-sm text-muted mt-4">
          Already have an account?{' '}
          <Link to="/login" state={location.state} className="text-primary hover:underline font-medium">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
