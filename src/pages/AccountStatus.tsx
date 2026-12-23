import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getUserRegistration, uploadRegistrationProof, type UserRegistration } from '../lib/registrations';

export default function AccountStatus() {
  const { user, emailVerified, loading: authLoading, registrationStatus, registrationLoading, registrationError, refreshRegistrationStatus } = useAuth();
  const [registration, setRegistration] = useState<UserRegistration | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    getUserRegistration(user.id)
      .then(data => {
        if (active) setRegistration(data);
      })
      .catch(requestError => {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Unable to load your registration.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  async function checkStatus() {
    if (!user) return;
    setChecking(true);
    setError('');
    try {
      setRegistration(await getUserRegistration(user.id));
      await refreshRegistrationStatus();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to refresh your registration.');
    } finally {
      setChecking(false);
    }
  }

  async function submitProof(event: React.FormEvent) {
    event.preventDefault();
    if (!user || !file) {
      setError('Select a transaction screenshot before submitting.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError('Choose a JPG, PNG, or WebP image no larger than 5 MB.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      await uploadRegistrationProof(user.id, file);
      const updated = await getUserRegistration(user.id);
      setRegistration(updated);
      setFile(null);
      setNotice('Your transaction screenshot has been submitted for review.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to upload your screenshot.');
    } finally {
      setSaving(false);
    }
  }

  if (authLoading || registrationLoading || loading) {
    return <div className="min-h-[55vh]" aria-busy="true" />;
  }

  if (!user) {
    return (
      <div className="mx-auto my-16 max-w-lg rounded-2xl border border-edge bg-surface p-8 text-center">
        <h1 className="font-display text-xl font-bold text-ink">Finish your registration</h1>
        <p className="mt-2 text-sm text-muted">Confirm your email, then sign in. Business accounts can submit payment proof after verification.</p>
        <Link to="/login" className="mt-5 inline-flex rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white">Sign in</Link>
      </div>
    );
  }

  const status = registration?.status ?? registrationStatus;
  const isPersonal = registration?.registration_type === 'personal';
  const isBusiness = registration?.registration_type === 'business';
  const needsProof = isBusiness && status === 'pending' && emailVerified && !registration?.payment_screenshot_path;
  const statusMessage = !emailVerified
    ? 'Verify your email address before using member features. Check your inbox for the confirmation link.'
    : !registration
      ? 'Your existing account remains active.'
      : isPersonal
        ? status === 'approved'
          ? 'Your personal account is verified and approved. You can now use member features.'
          : 'Your email is verified. Your personal account approval is being completed.'
        : status === 'approved'
          ? 'Your business account is approved. You can now use member features.'
          : status === 'rejected'
            ? 'Your business registration was not approved. Please contact SGR Arena support for help.'
            : registration.payment_screenshot_path
              ? 'Your business payment proof is in the review queue. Member features will unlock after approval.'
              : 'Submit your EasyPaisa transaction screenshot to complete your business registration.';

  return (
    <div className="mx-auto my-10 max-w-2xl px-4">
      <section className="rounded-2xl border border-edge bg-surface p-6 sm:p-8">
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-primary-light text-primary">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l2.5 2.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" /></svg>
        </div>
        <h1 className="font-display text-2xl font-bold text-ink">
          {isPersonal ? 'Personal account status' : isBusiness ? 'Business registration review' : 'Account status'}
        </h1>
        <p className="mt-2 text-sm text-muted">
          {statusMessage}
        </p>

        {isBusiness && status === 'pending' && emailVerified && (
          <div className="mt-6 rounded-xl border border-edge bg-bg p-4">
            {!registration.payment_screenshot_path && (
              <>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Pay through EasyPaisa</p>
                <p className="mt-1 text-lg font-bold text-ink">+92334-5729722</p>
              </>
            )}
            {registration?.payment_screenshot_path && <p className="mt-2 text-xs font-medium text-success">Transaction screenshot received</p>}
            <button type="button" onClick={() => void checkStatus()} disabled={checking || registrationLoading} className="mt-3 text-xs font-semibold text-primary hover:underline disabled:opacity-50">
              {checking || registrationLoading ? 'Checking…' : 'Refresh approval status'}
            </button>
          </div>
        )}

        {needsProof && (
          <form onSubmit={submitProof} className="mt-6 space-y-3">
            <label htmlFor="proof-retry" className="block text-xs font-semibold text-ink">Transaction screenshot</label>
            <input id="proof-retry" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => setFile(event.target.files?.[0] ?? null)} className="w-full rounded-lg border border-edge bg-bg px-3 py-2 text-xs file:mr-3 file:rounded-md file:border-0 file:bg-primary-light file:px-3 file:py-1.5 file:font-semibold file:text-primary" />
            <p className="text-[11px] text-muted">JPG, PNG, or WebP; maximum 5 MB. Your screenshot is visible only to you and the Super Admin team.</p>
            <button type="submit" disabled={saving || !file} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
              {saving ? 'Uploading…' : 'Submit payment proof'}
            </button>
          </form>
        )}

        {error && <p role="alert" className="mt-4 rounded-lg bg-danger/5 p-3 text-sm text-danger">{error}</p>}
        {registrationError && <p role="alert" className="mt-4 rounded-lg bg-danger/5 p-3 text-sm text-danger">{registrationError}</p>}
        {notice && <p role="status" className="mt-4 rounded-lg bg-success-light p-3 text-sm text-success">{notice}</p>}
        {emailVerified && (!registration || status === 'approved') && <Link to="/profile" className="mt-6 inline-flex rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white">Continue to your account</Link>}
        <Link to="/" className="mt-6 block text-sm font-medium text-primary hover:underline">Back to SGR Arena</Link>
      </section>
    </div>
  );
}
