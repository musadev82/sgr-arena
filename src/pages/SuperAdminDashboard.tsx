import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  getAdminRegistrations,
  getRegistrationProofUrl,
  reviewRegistration,
  type RegistrationStatus,
  type RegistrationType,
  type UserRegistration,
} from '../lib/registrations';

type Filter = 'all' | RegistrationStatus;

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All accounts' },
  { key: 'pending', label: 'Needs review' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Declined' },
];

const statusClass: Record<RegistrationStatus, string> = {
  pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  rejected: 'bg-rose-50 text-rose-700 ring-rose-200',
};

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export default function SuperAdminDashboard() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [registrations, setRegistrations] = useState<UserRegistration[]>([]);
  const [registrationType, setRegistrationType] = useState<RegistrationType>('business');
  const [filter, setFilter] = useState<Filter>('pending');
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ name: string; url: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRegistrations(await getAdminRegistrations());
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to load registrations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const typeCounts = useMemo(() => ({
    personal: registrations.filter(item => item.registration_type === 'personal').length,
    business: registrations.filter(item => item.registration_type === 'business').length,
  }), [registrations]);

  const typeRegistrations = registrations.filter(item => item.registration_type === registrationType);
  const counts = useMemo(() => ({
    all: typeRegistrations.length,
    pending: typeRegistrations.filter(item => item.status === 'pending').length,
    approved: typeRegistrations.filter(item => item.status === 'approved').length,
    rejected: typeRegistrations.filter(item => item.status === 'rejected').length,
  }), [typeRegistrations]);
  const visibleRegistrations = typeRegistrations.filter(item => filter === 'all' || item.status === filter);

  async function handleReview(item: UserRegistration, status: 'approved' | 'rejected') {
    if (!user || updatingId) return;
    setUpdatingId(item.user_id);
    setError('');
    try {
      await reviewRegistration(item.user_id, user.id, status);
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to update this registration.');
    } finally {
      setUpdatingId(null);
    }
  }

  async function showProof(item: UserRegistration) {
    if (!item.payment_screenshot_path) return;
    setError('');
    try {
      const url = await getRegistrationProofUrl(item.payment_screenshot_path);
      setPreview({ name: item.business_name || item.email, url });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unable to open the payment screenshot.');
    }
  }

  async function handleSignOut() {
    const { error: signOutError } = await signOut();
    if (signOutError) {
      setError(signOutError.message);
      return;
    }
    navigate('/admin/login', { replace: true });
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      <aside className="hidden w-64 shrink-0 flex-col bg-slate-950 text-white md:flex">
        <div className="border-b border-white/10 px-6 py-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-sm font-bold text-violet-300">SGR</div>
            <div>
              <p className="text-sm font-bold">SGR Arena</p>
              <p className="text-[11px] text-slate-400">Super Admin</p>
            </div>
          </div>
        </div>
        <div className="mx-4 mt-5 rounded-xl border border-violet-400/15 bg-violet-400/10 px-3 py-2.5 text-[11px] font-semibold text-violet-200">
          Secure account management
        </div>
        <nav className="mt-5 space-y-1 px-3">
          {FILTERS.map(item => (
            <button key={item.key} type="button" onClick={() => setFilter(item.key)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-xs font-medium transition-colors ${filter === item.key ? 'bg-violet-500 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'}`}>
              <span>{item.label}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] ${filter === item.key ? 'bg-white/15 text-white' : 'bg-white/5 text-slate-400'}`}>{counts[item.key]}</span>
            </button>
          ))}
        </nav>
        <div className="mt-auto border-t border-white/10 p-4">
          <p className="truncate px-2 text-[11px] text-slate-400">{user?.email}</p>
          <button type="button" onClick={handleSignOut} className="mt-3 w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-300 hover:bg-rose-400/10 hover:text-rose-300">Sign out</button>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-4 backdrop-blur sm:px-8">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-violet-600">Management portal</p>
            <h1 className="mt-0.5 font-display text-lg font-bold sm:text-xl">Account verification</h1>
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Refresh</button>
        </header>

        <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight">Registration overview</h2>
              <p className="mt-1 text-sm text-slate-500">Review account verification and business applications.</p>
            </div>
            <p className="text-xs text-slate-500">Payment destination <strong className="ml-1 text-slate-700">EasyPaisa · +92334-5729722</strong></p>
          </div>

          <section aria-label="Registration type" className="grid gap-3 sm:grid-cols-2">
            {(['personal', 'business'] as const).map(type => (
              <button
                key={type}
                type="button"
                onClick={() => { setRegistrationType(type); setFilter(type === 'personal' ? 'all' : 'pending'); }}
                aria-pressed={registrationType === type}
                className={`rounded-xl border bg-white p-4 text-left shadow-sm transition ${registrationType === type ? 'border-violet-300 ring-2 ring-violet-100' : 'border-slate-200 hover:border-slate-300'}`}
              >
                <p className="text-xs font-medium text-slate-500">{type === 'personal' ? 'Personal Registrations' : 'Business Registrations'}</p>
                <p className="mt-2 text-2xl font-bold text-slate-900">{typeCounts[type]}</p>
              </button>
            ))}
          </section>

          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {FILTERS.map((item, index) => (
              <button key={item.key} type="button" onClick={() => setFilter(item.key)} className={`rounded-xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow ${filter === item.key ? 'border-violet-300 ring-2 ring-violet-100' : 'border-slate-200'}`}>
                <p className="text-xs font-medium text-slate-500">{item.label}</p>
                <p className={`mt-2 text-2xl font-bold ${index === 1 ? 'text-amber-600' : index === 2 ? 'text-emerald-600' : index === 3 ? 'text-rose-600' : 'text-slate-900'}`}>{counts[item.key]}</p>
              </button>
            ))}
          </section>

          {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold">
                  {registrationType === 'personal' ? 'Personal Registrations' : 'Business Registrations'} · {FILTERS.find(item => item.key === filter)?.label}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">Email verification, registration details, and approval status</p>
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{visibleRegistrations.length} records</span>
            </div>
            {loading ? (
              <div className="p-10 text-center text-sm text-slate-500">Loading registrations…</div>
            ) : visibleRegistrations.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-sm font-semibold text-slate-700">Nothing to review here</p>
                <p className="mt-1 text-xs text-slate-500">New account registrations will appear in this list.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1040px] text-left">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3 font-semibold">User email</th>
                      <th className="px-5 py-3 font-semibold">Business details</th>
                      <th className="px-5 py-3 font-semibold">Registration type</th>
                      <th className="px-5 py-3 font-semibold">Email verification</th>
                      <th className="px-5 py-3 font-semibold">Registration date</th>
                      <th className="px-5 py-3 font-semibold">Payment proof</th>
                      <th className="px-5 py-3 font-semibold">Approval status</th>
                      <th className="px-5 py-3 text-right font-semibold">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRegistrations.map(item => (
                      <tr key={item.user_id} className="align-middle hover:bg-slate-50/70">
                        <td className="px-5 py-4">
                          <p className="text-sm font-semibold text-slate-800">{item.email}</p>
                        </td>
                        <td className="max-w-xs px-5 py-4">
                          {item.registration_type === 'business' ? (
                            <>
                              <p className="text-sm font-semibold text-slate-800">{item.business_name || 'Not provided for this existing registration'}</p>
                              {item.business_information && <p className="mt-1 line-clamp-3 text-xs leading-5 text-slate-500">{item.business_information}</p>}
                            </>
                          ) : <span className="text-xs text-slate-400">Not applicable</span>}
                        </td>
                        <td className="whitespace-nowrap px-5 py-4 text-xs capitalize text-slate-600">{item.registration_type}</td>
                        <td className="whitespace-nowrap px-5 py-4">
                          <span className={`text-xs font-medium ${item.email_verified_at ? 'text-emerald-700' : 'text-amber-700'}`}>
                            {item.email_verified_at ? 'Verified' : 'Not verified'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">{formatDate(item.submitted_at)}</td>
                        <td className="px-5 py-4">
                          {item.registration_type === 'personal' ? (
                            <span className="text-xs text-slate-400">Not required</span>
                          ) : item.payment_screenshot_path ? (
                            <button type="button" onClick={() => void showProof(item)} className="text-xs font-semibold text-violet-700 hover:underline">View screenshot ↗</button>
                          ) : <span className="text-xs text-slate-400">Not submitted</span>}
                        </td>
                        <td className="px-5 py-4">
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${statusClass[item.status]}`}>{item.status}</span>
                        </td>
                        <td className="px-5 py-4">
                          {item.registration_type === 'business' && item.status === 'pending' ? (
                            <div className="flex justify-end gap-2">
                              <button type="button" disabled={updatingId !== null || !item.payment_screenshot_path} onClick={() => void handleReview(item, 'approved')} className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40">{updatingId === item.user_id ? 'Saving…' : 'Approve'}</button>
                              <button type="button" disabled={updatingId !== null} onClick={() => void handleReview(item, 'rejected')} className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-rose-200 hover:text-rose-600 disabled:opacity-40">Decline</button>
                            </div>
                          ) : <span className="block text-right text-xs text-slate-400">{item.reviewed_at ? formatDate(item.reviewed_at) : '—'}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <p className="text-center text-[11px] text-slate-400">Payment screenshots are private and available only to the account owner and authorized super admins.</p>
        </div>
      </main>

      {preview && (
        <div role="presentation" onClick={() => setPreview(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
          <section role="dialog" aria-modal="true" aria-label={`Payment screenshot from ${preview.name}`} onClick={event => event.stopPropagation()} className="w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div><p className="text-sm font-bold text-slate-800">Transaction screenshot</p><p className="text-xs text-slate-500">{preview.name}</p></div>
              <button type="button" onClick={() => setPreview(null)} aria-label="Close screenshot" className="rounded-md px-2 py-1 text-xl text-slate-500 hover:bg-slate-100">×</button>
            </div>
            <div className="flex max-h-[75vh] justify-center overflow-auto bg-slate-100 p-3">
              <img src={preview.url} alt={`Payment transaction screenshot submitted by ${preview.name}`} className="h-auto max-h-[70vh] max-w-full object-contain" />
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
