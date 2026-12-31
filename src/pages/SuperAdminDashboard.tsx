import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  getAdminRegistrations,
  getAdminUserHistoryEvents,
  getRegistrationProofUrl,
  reactivateUserAccount,
  removeUserAccount,
  reviewRegistration,
  type RegistrationStatus,
  type RegistrationType,
  type UserHistoryEvent,
  type UserRegistration,
} from '../lib/registrations';
import {
  extractSupabaseError,
  formatPKR,
  getAdminPartnerRequestsByType,
  getPartnerFeeAmount,
  getPartnerProofUrl,
  PARTNER_PAYMENT_ACCOUNT,
  PARTNER_PAYMENT_METHOD,
  PARTNER_REQUEST_LABELS,
  reviewPartnerRequest,
  type PartnerRequest,
  type PartnerRequestStatus,
  type PartnerRequestType,
} from '../lib/partnerRequests';
import { fetchBlogsFromSupabase, fetchPublishedBlogsCount } from '../lib/blogsService';
import type { Blog } from '../data/blogs';

type Filter = 'all' | 'pending' | 'approved' | 'rejected';
type AdminSection = 'registrations' | 'ads' | 'affiliate' | 'blogs' | 'history';
type PartnerFilter = 'all' | PartnerRequestStatus;
type HistoryTypeFilter = 'all' | RegistrationType;
type HistoryStatusFilter = 'all' | 'approved' | 'removed' | 'rejected' | 'pending';
type HistorySort = 'reg_desc' | 'reg_asc' | 'rem_desc' | 'rem_asc';

const FILTERS: Array<{ key: Filter; label: string }> = [
  { key: 'all', label: 'All accounts' },
  { key: 'pending', label: 'Needs approval' },
  { key: 'approved', label: 'Active accounts' },
  { key: 'rejected', label: 'Declined' },
];

const PARTNER_FILTERS: Array<{ key: PartnerFilter; label: string }> = [
  { key: 'all', label: 'All requests' },
  { key: 'pending', label: 'Needs approval' },
  { key: 'approved', label: 'Approved partners' },
  { key: 'rejected', label: 'Declined' },
  { key: 'revoked', label: 'Revoked' },
];

const statusClass: Record<RegistrationStatus, string> = {
  pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  rejected: 'bg-rose-50 text-rose-700 ring-rose-200',
  removed: 'bg-slate-100 text-slate-700 ring-slate-300',
};

const partnerStatusClass: Record<PartnerRequestStatus, string> = {
  pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  rejected: 'bg-rose-50 text-rose-700 ring-rose-200',
  revoked: 'bg-slate-100 text-slate-700 ring-slate-300',
};

function getDisplayName(item: UserRegistration): string {
  if (item.registration_type === 'business') {
    return item.business_name || item.full_name || item.email;
  }
  return item.full_name || item.email;
}

function getStatusLabel(status: RegistrationStatus): string {
  if (status === 'approved') return 'Active';
  if (status === 'pending') return 'Pending';
  if (status === 'rejected') return 'Declined';
  return 'Removed';
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

interface PartnerRequestsModuleProps {
  requestType: PartnerRequestType;
  title: string;
  description: string;
  approvedLabel: string;
  requests: PartnerRequest[];
  filter: PartnerFilter;
  onFilterChange: (filter: PartnerFilter) => void;
  loading: boolean;
  error: string;
  updatingId: string | null;
  onReview: (item: PartnerRequest, status: 'approved' | 'rejected') => void;
  onPreviewProof: (item: PartnerRequest) => void;
}

function PartnerRequestsModule({
  requestType,
  title,
  description,
  approvedLabel,
  requests,
  filter,
  onFilterChange,
  loading,
  error,
  updatingId,
  onReview,
  onPreviewProof,
}: PartnerRequestsModuleProps) {
  const counts = useMemo(
    () => ({
      all: requests.length,
      pending: requests.filter(item => item.status === 'pending').length,
      approved: requests.filter(item => item.status === 'approved').length,
      rejected: requests.filter(item => item.status === 'rejected').length,
      revoked: requests.filter(item => item.status === 'revoked').length,
    }),
    [requests],
  );
  const visibleRequests = requests.filter(item => filter === 'all' || item.status === filter);
  const requiredFee = formatPKR(getPartnerFeeAmount(requestType));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight">{title}</h2>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
        <div className="text-left sm:text-right">
          <p className="text-xs text-slate-500">
            Required fee <strong className="ml-1 text-violet-700">{requiredFee}</strong>
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Payment destination <strong className="ml-1 text-slate-700">{PARTNER_PAYMENT_METHOD} · {PARTNER_PAYMENT_ACCOUNT}</strong>
          </p>
        </div>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {PARTNER_FILTERS.map((item, index) => (
          <button
            key={item.key}
            type="button"
            onClick={() => onFilterChange(item.key)}
            className={`rounded-xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow ${
              filter === item.key ? 'border-violet-300 ring-2 ring-violet-100' : 'border-slate-200'
            }`}
          >
            <p className="text-xs font-medium text-slate-500">{item.label}</p>
            <p className={`mt-2 text-2xl font-bold ${index === 1 ? 'text-amber-600' : index === 2 ? 'text-emerald-600' : index === 3 ? 'text-rose-600' : index === 4 ? 'text-slate-600' : 'text-slate-900'}`}>
              {counts[item.key]}
            </p>
          </button>
        ))}
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="text-sm font-bold">
              {title} · {PARTNER_FILTERS.find(item => item.key === filter)?.label}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Approving a request immediately displays the {approvedLabel} badge on the business&apos;s profile.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
            {visibleRequests.length} records
          </span>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading requests…</div>
        ) : visibleRequests.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-slate-700">No requests here yet</p>
            <p className="mt-1 text-xs text-slate-500">
              {requests.length > 0 && filter !== 'all'
                ? `There are ${requests.length} total request${requests.length === 1 ? '' : 's'} under other statuses.`
                : `New business submissions for ${requestType === 'ads' ? 'ads' : 'affiliate marketing'} will appear here.`}
            </p>
            {requests.length > 0 && filter !== 'all' && (
              <button
                type="button"
                onClick={() => onFilterChange('all')}
                className="mt-3 text-xs font-semibold text-violet-700 hover:underline"
              >
                Show all {requests.length} requests
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] text-left">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">Business / User name</th>
                  <th className="px-5 py-3 font-semibold">Email</th>
                  <th className="px-5 py-3 font-semibold">Registration type</th>
                  <th className="px-5 py-3 font-semibold">Payment amount</th>
                  <th className="px-5 py-3 font-semibold">Payment screenshot</th>
                  <th className="px-5 py-3 font-semibold">Request date</th>
                  <th className="px-5 py-3 font-semibold">Request status</th>
                  <th className="px-5 py-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleRequests.map(item => (
                  <tr key={item.id} className="align-middle hover:bg-slate-50/70">
                    <td className="max-w-xs px-5 py-4">
                      <p className="text-sm font-semibold text-slate-800">{item.business_name}</p>
                      {item.business_information && (
                        <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-500">{item.business_information}</p>
                      )}
                      {item.business_website && (
                        <a
                          href={item.business_website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-0.5 inline-block text-xs font-medium text-violet-700 hover:underline"
                        >
                          {item.business_website}
                        </a>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <p className="text-sm text-slate-800">{item.contact_email}</p>
                      {item.phone_number && <p className="text-xs text-slate-500">{item.phone_number}</p>}
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${
                          item.request_type === 'ads'
                            ? 'bg-blue-50 text-blue-700 ring-blue-200'
                            : 'bg-violet-50 text-violet-700 ring-violet-200'
                        }`}
                      >
                        {PARTNER_REQUEST_LABELS[item.request_type]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      <span className="text-sm font-bold text-slate-900">
                        {formatPKR(item.payment_amount ?? getPartnerFeeAmount(item.request_type))}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      <button
                        type="button"
                        onClick={() => onPreviewProof(item)}
                        className="text-xs font-semibold text-violet-700 hover:underline"
                      >
                        View screenshot ↗
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">{formatDate(item.submitted_at)}</td>
                    <td className="whitespace-nowrap px-5 py-4">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${partnerStatusClass[item.status]}`}>
                        {item.status === 'approved'
                          ? approvedLabel
                          : item.status === 'pending'
                            ? 'Pending approval'
                            : item.status === 'revoked'
                              ? 'Revoked'
                              : 'Declined'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4">
                      {item.status === 'pending' ? (
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={updatingId !== null}
                            onClick={() => onReview(item, 'approved')}
                            className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                          >
                            {updatingId === item.id ? 'Saving…' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={updatingId !== null}
                            onClick={() => onReview(item, 'rejected')}
                            className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-rose-200 hover:text-rose-600 disabled:opacity-40"
                          >
                            Decline
                          </button>
                        </div>
                      ) : (
                        <span className="block text-right text-xs text-slate-400">
                          {item.reviewed_at ? formatDate(item.reviewed_at) : '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="text-center text-[11px] text-slate-400">
        Payment screenshots are private and available only to the request owner and authorized super admins.
      </p>
    </>
  );
}

export default function SuperAdminDashboard() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [section, setSection] = useState<AdminSection>('registrations');
  const [registrations, setRegistrations] = useState<UserRegistration[]>([]);
  const [registrationType, setRegistrationType] = useState<RegistrationType>('business');
  const [filter, setFilter] = useState<Filter>('pending');
  const [partnerError, setPartnerError] = useState('');
  const [adsRequests, setAdsRequests] = useState<PartnerRequest[]>([]);
  const [affiliateRequests, setAffiliateRequests] = useState<PartnerRequest[]>([]);
  const [adsLoading, setAdsLoading] = useState(true);
  const [affiliateLoading, setAffiliateLoading] = useState(true);
  const [adsError, setAdsError] = useState('');
  const [affiliateError, setAffiliateError] = useState('');
  const [adsFilter, setAdsFilter] = useState<PartnerFilter>('all');
  const [affiliateFilter, setAffiliateFilter] = useState<PartnerFilter>('all');
  const [publishedBlogs, setPublishedBlogs] = useState<Blog[]>([]);
  const [publishedBlogsCount, setPublishedBlogsCount] = useState(0);
  const [blogsError, setBlogsError] = useState('');
  const [historyEvents, setHistoryEvents] = useState<UserHistoryEvent[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<HistoryTypeFilter>('all');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<HistoryStatusFilter>('all');
  const [historySort, setHistorySort] = useState<HistorySort>('reg_desc');
  const [removeTarget, setRemoveTarget] = useState<UserRegistration | null>(null);
  const [removeReason, setRemoveReason] = useState('');
  const [removeError, setRemoveError] = useState('');
  const [reactivateTarget, setReactivateTarget] = useState<UserRegistration | null>(null);
  const [reactivateError, setReactivateError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [actionWarning, setActionWarning] = useState('');
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ name: string; url: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setAdsLoading(true);
    setAffiliateLoading(true);
    setError('');
    setPartnerError('');
    setAdsError('');
    setAffiliateError('');
    setBlogsError('');
    setHistoryError('');

    const [regResult, adsResult, affiliateResult, blogCountResult, blogsListResult, historyResult] = await Promise.allSettled([
      getAdminRegistrations(),
      getAdminPartnerRequestsByType('ads'),
      getAdminPartnerRequestsByType('affiliate'),
      fetchPublishedBlogsCount(),
      fetchBlogsFromSupabase(user),
      getAdminUserHistoryEvents(),
    ]);

    if (regResult.status === 'fulfilled') {
      setRegistrations(regResult.value);
    } else {
      console.error('[SuperAdminDashboard] Failed to load registrations:', regResult.reason);
      setError(extractSupabaseError(regResult.reason).message || 'Unable to load registrations.');
    }

    if (adsResult.status === 'fulfilled') {
      setAdsRequests(adsResult.value);
    } else {
      console.error('[SuperAdminDashboard] Failed to load Ads requests:', adsResult.reason);
      setAdsError(extractSupabaseError(adsResult.reason).message || 'Unable to load Requests for Ads.');
    }
    setAdsLoading(false);

    if (affiliateResult.status === 'fulfilled') {
      setAffiliateRequests(affiliateResult.value);
    } else {
      console.error('[SuperAdminDashboard] Failed to load Affiliate requests:', affiliateResult.reason);
      setAffiliateError(extractSupabaseError(affiliateResult.reason).message || 'Unable to load Requests for Affiliate Marketing.');
    }
    setAffiliateLoading(false);

    if (blogsListResult.status === 'fulfilled') {
      setPublishedBlogs(blogsListResult.value);
    } else {
      console.error('[SuperAdminDashboard] Failed to load published blogs:', blogsListResult.reason);
      setBlogsError(extractSupabaseError(blogsListResult.reason).message || 'Unable to load published blogs.');
    }

    if (blogCountResult.status === 'fulfilled') {
      setPublishedBlogsCount(blogCountResult.value);
    } else if (blogsListResult.status === 'fulfilled') {
      setPublishedBlogsCount(blogsListResult.value.length);
    }

    if (historyResult.status === 'fulfilled') {
      setHistoryEvents(historyResult.value);
    } else {
      console.error('[SuperAdminDashboard] Failed to load user history events:', historyResult.reason);
      const msg = extractSupabaseError(historyResult.reason).message;
      if (msg) setHistoryError(msg);
    }

    setLoading(false);
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  // Exclude soft-removed users from active Account Verification lists & counters.
  const activePool = useMemo(
    () => registrations.filter(item => item.status !== 'removed'),
    [registrations],
  );
  const removedUsersCount = useMemo(
    () => registrations.filter(item => item.status === 'removed').length,
    [registrations],
  );

  const typeCounts = useMemo(() => ({
    personal: activePool.filter(item => item.registration_type === 'personal').length,
    business: activePool.filter(item => item.registration_type === 'business').length,
  }), [activePool]);

  const typeRegistrations = activePool.filter(item => item.registration_type === registrationType);
  const counts = useMemo(() => ({
    all: typeRegistrations.length,
    pending: typeRegistrations.filter(item => item.status === 'pending').length,
    approved: typeRegistrations.filter(item => item.status === 'approved').length,
    rejected: typeRegistrations.filter(item => item.status === 'rejected').length,
  }), [typeRegistrations]);
  const visibleRegistrations = typeRegistrations.filter(item => filter === 'all' || item.status === filter);

  const filteredHistory = useMemo(() => {
    const query = historySearch.trim().toLowerCase();
    const list = registrations.filter(item => {
      if (historyTypeFilter !== 'all' && item.registration_type !== historyTypeFilter) return false;
      if (historyStatusFilter !== 'all' && item.status !== historyStatusFilter) return false;
      if (query) {
        const hay = `${item.full_name ?? ''} ${item.business_name ?? ''} ${item.email}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (historySort === 'reg_asc') {
        return Date.parse(a.submitted_at) - Date.parse(b.submitted_at);
      }
      if (historySort === 'rem_desc') {
        const aTime = a.removed_at ? Date.parse(a.removed_at) : 0;
        const bTime = b.removed_at ? Date.parse(b.removed_at) : 0;
        return bTime - aTime;
      }
      if (historySort === 'rem_asc') {
        const aTime = a.removed_at ? Date.parse(a.removed_at) : Number.MAX_SAFE_INTEGER;
        const bTime = b.removed_at ? Date.parse(b.removed_at) : Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      }
      return Date.parse(b.submitted_at) - Date.parse(a.submitted_at);
    });
  }, [registrations, historySearch, historyTypeFilter, historyStatusFilter, historySort]);

  const pendingAdsCount = adsRequests.filter(item => item.status === 'pending').length;
  const pendingAffiliateCount = affiliateRequests.filter(item => item.status === 'pending').length;

  const sectionTabs: Array<{ key: AdminSection; label: string; badge: number }> = [
    { key: 'registrations', label: 'Account Verification', badge: activePool.filter(item => item.registration_type === 'business' && item.status === 'pending').length },
    { key: 'ads', label: 'Requests for Ads', badge: pendingAdsCount },
    { key: 'affiliate', label: 'Requests for Affiliate Marketing', badge: pendingAffiliateCount },
    { key: 'blogs', label: 'Blogs', badge: publishedBlogsCount },
    { key: 'history', label: 'User History', badge: removedUsersCount || registrations.length },
  ];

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

  async function handlePartnerReview(item: PartnerRequest, status: 'approved' | 'rejected') {
    if (!user || user.app_metadata?.role !== 'super_admin' || updatingId) return;
    const setTypeError = item.request_type === 'ads' ? setAdsError : setAffiliateError;
    setUpdatingId(item.id);
    setPartnerError('');
    setTypeError('');
    try {
      await reviewPartnerRequest(item.id, user.id, status);
      await load();
    } catch (requestError) {
      console.error('[SuperAdminDashboard] Partner review failed:', requestError);
      const message = extractSupabaseError(requestError).message || 'Unable to update this request.';
      setTypeError(message);
      setPartnerError(message);
    } finally {
      setUpdatingId(null);
    }
  }

  async function showPartnerProof(item: PartnerRequest) {
    const setTypeError = item.request_type === 'ads' ? setAdsError : setAffiliateError;
    setPartnerError('');
    setTypeError('');
    try {
      const url = await getPartnerProofUrl(item.payment_screenshot_path);
      setPreview({ name: item.business_name || item.contact_email, url });
    } catch (requestError) {
      console.error('[SuperAdminDashboard] Partner proof preview failed:', requestError);
      const message = extractSupabaseError(requestError).message || 'Unable to open the payment screenshot.';
      setTypeError(message);
      setPartnerError(message);
    }
  }

  async function confirmRemoveUser() {
    if (!user || user.app_metadata?.role !== 'super_admin' || !removeTarget || updatingId) return;
    if (removeTarget.user_id === user.id) {
      setRemoveError('You cannot remove your own Super Admin account.');
      return;
    }
    setUpdatingId(removeTarget.user_id);
    setRemoveError('');
    setActionNotice('');
    setActionWarning('');
    try {
      const result = await removeUserAccount(removeTarget.user_id, removeReason);
      const label = getDisplayName(removeTarget);
      setRemoveTarget(null);
      setRemoveReason('');
      setActionNotice(`${label} (${removeTarget.email}) has been removed and archived in User History.`);
      if (result.warning) setActionWarning(result.warning);
      await load();
    } catch (requestError) {
      console.error('[SuperAdminDashboard] Remove user failed:', requestError);
      setRemoveError(extractSupabaseError(requestError).message || 'Unable to remove this user.');
    } finally {
      setUpdatingId(null);
    }
  }

  async function confirmReactivateUser() {
    if (!user || user.app_metadata?.role !== 'super_admin' || !reactivateTarget || updatingId) return;
    setUpdatingId(reactivateTarget.user_id);
    setReactivateError('');
    setActionNotice('');
    setActionWarning('');
    try {
      const result = await reactivateUserAccount(reactivateTarget.user_id);
      const label = getDisplayName(reactivateTarget);
      setReactivateTarget(null);
      setActionNotice(`${label} (${reactivateTarget.email}) has been reactivated. Previous partner badges were not restored.`);
      if (result.warning) setActionWarning(result.warning);
      await load();
    } catch (requestError) {
      console.error('[SuperAdminDashboard] Reactivate user failed:', requestError);
      setReactivateError(extractSupabaseError(requestError).message || 'Unable to reactivate this user.');
    } finally {
      setUpdatingId(null);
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
        <div className="mt-5 px-3">
          <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Sections</p>
          <div className="space-y-1">
            {sectionTabs.map(tab => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSection(tab.key)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition-colors ${
                  section === tab.key ? 'bg-violet-500 text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                <span className="leading-snug">{tab.label}</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] ${section === tab.key ? 'bg-white/15 text-white' : 'bg-white/5 text-slate-400'}`}>
                  {tab.badge}
                </span>
              </button>
            ))}
          </div>
        </div>
        {section === 'registrations' && (
          <nav className="mt-5 border-t border-white/10 pt-4 space-y-1 px-3">
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">Account status</p>
            {FILTERS.map(item => (
              <button key={item.key} type="button" onClick={() => setFilter(item.key)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${filter === item.key ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'}`}>
                <span>{item.label}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] ${filter === item.key ? 'bg-white/15 text-white' : 'bg-white/5 text-slate-400'}`}>{counts[item.key]}</span>
              </button>
            ))}
          </nav>
        )}
        <div className="mt-auto border-t border-white/10 p-4">
          <p className="truncate px-2 text-[11px] text-slate-400">{user?.email}</p>
          <button type="button" onClick={handleSignOut} className="mt-3 w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-300 hover:bg-rose-400/10 hover:text-rose-300">Sign out</button>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-4 backdrop-blur sm:px-8">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-violet-600">Management portal</p>
            <h1 className="mt-0.5 font-display text-lg font-bold sm:text-xl">
              {section === 'registrations'
                ? 'Account verification'
                : section === 'ads'
                  ? 'Requests for Ads'
                  : section === 'affiliate'
                    ? 'Requests for Affiliate Marketing'
                    : section === 'history'
                      ? 'User History'
                      : 'Blogs overview'}
            </h1>
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Refresh</button>
        </header>

        {/* Always-visible module navigation bar (desktop + mobile) */}
        <nav aria-label="Admin dashboard modules" className="flex gap-2 overflow-x-auto border-b border-slate-200 bg-white px-4 py-2.5 sm:px-8">
          {sectionTabs.map(tab => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSection(tab.key)}
              aria-current={section === tab.key ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                section === tab.key
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-violet-200 hover:text-violet-700'
              }`}
            >
              <span>{tab.label}</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${section === tab.key ? 'bg-white/20 text-white' : 'bg-white text-slate-600'}`}>
                {tab.badge}
              </span>
            </button>
          ))}
        </nav>

        <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-8">
          {actionNotice && (
            <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              <span>{actionNotice}</span>
              <button type="button" onClick={() => setActionNotice('')} className="text-xs font-semibold hover:underline">Dismiss</button>
            </div>
          )}
          {actionWarning && (
            <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <span>{actionWarning}</span>
              <button type="button" onClick={() => setActionWarning('')} className="text-xs font-semibold hover:underline">Dismiss</button>
            </div>
          )}
          {section === 'registrations' && (
          <>
          {(partnerError || adsError || affiliateError) && (
            <div role="alert" className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {adsError && <p><strong className="font-semibold">Requests for Ads error:</strong> {adsError}</p>}
              {affiliateError && <p><strong className="font-semibold">Requests for Affiliate Marketing error:</strong> {affiliateError}</p>}
              {partnerError && !adsError && !affiliateError && <p><strong className="font-semibold">Partner requests error:</strong> {partnerError}</p>}
            </div>
          )}
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-bold tracking-tight">Registration overview</h2>
              <p className="mt-1 text-sm text-slate-500">Review account verification and business applications.</p>
            </div>
            <p className="text-xs text-slate-500">Payment destination <strong className="ml-1 text-slate-700">{PARTNER_PAYMENT_METHOD} · {PARTNER_PAYMENT_ACCOUNT}</strong></p>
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
                <p className="text-xs font-medium text-slate-500">{type === 'personal' ? 'Active Personal Users' : 'Business Accounts & Requests'}</p>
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
                  {registrationType === 'personal' ? 'Personal Accounts' : 'Business Accounts'} · {FILTERS.find(item => item.key === filter)?.label}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {registrationType === 'personal'
                    ? 'Active personal user accounts registered directly without email confirmation.'
                    : 'Review upcoming business requests with payment proof and view active business accounts.'}
                </p>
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
                      <th className="px-5 py-3 font-semibold">Account type</th>
                      <th className="px-5 py-3 font-semibold">Registration date</th>
                      <th className="px-5 py-3 font-semibold">Payment proof</th>
                      <th className="px-5 py-3 font-semibold">Account status</th>
                      <th className="px-5 py-3 text-right font-semibold">Action</th>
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
                        <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">{formatDate(item.submitted_at)}</td>
                        <td className="px-5 py-4">
                          {item.registration_type === 'personal' ? (
                            <span className="text-xs text-slate-400">Not required</span>
                          ) : item.payment_screenshot_path ? (
                            <button type="button" onClick={() => void showProof(item)} className="text-xs font-semibold text-violet-700 hover:underline">View screenshot ↗</button>
                          ) : <span className="text-xs text-slate-400">Not submitted</span>}
                        </td>
                        <td className="px-5 py-4">
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${statusClass[item.status]}`}>
                            {item.status === 'approved' ? 'Active' : item.status === 'pending' ? 'Pending approval' : 'Declined'}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex flex-wrap justify-end gap-2">
                            {item.registration_type === 'business' && item.status === 'pending' ? (
                              <>
                                <button type="button" disabled={updatingId !== null || !item.payment_screenshot_path} onClick={() => void handleReview(item, 'approved')} className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40">{updatingId === item.user_id ? 'Saving…' : 'Approve'}</button>
                                <button type="button" disabled={updatingId !== null} onClick={() => void handleReview(item, 'rejected')} className="rounded-md border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-rose-200 hover:text-rose-600 disabled:opacity-40">Decline</button>
                              </>
                            ) : (
                              <span className="self-center text-xs text-slate-400">{item.reviewed_at ? formatDate(item.reviewed_at) : '—'}</span>
                            )}
                            {item.user_id !== user?.id && (
                              <button
                                type="button"
                                disabled={updatingId !== null}
                                onClick={() => {
                                  setRemoveError('');
                                  setRemoveReason('');
                                  setRemoveTarget(item);
                                }}
                                className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-600 hover:text-white disabled:opacity-40"
                              >
                                Remove User
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <p className="text-center text-[11px] text-slate-400">Payment screenshots are private and available only to the account owner and authorized super admins.</p>

          <div className="space-y-6 border-t border-slate-200 pt-8">
            <PartnerRequestsModule
              requestType="ads"
              title="Requests for Ads"
              description="Review business advertising requests and payment proofs. Approved businesses earn the Ads Partner badge."
              approvedLabel="Ads Partner"
              requests={adsRequests}
              filter={adsFilter}
              onFilterChange={setAdsFilter}
              loading={adsLoading}
              error={adsError}
              updatingId={updatingId}
              onReview={(item, status) => void handlePartnerReview(item, status)}
              onPreviewProof={item => void showPartnerProof(item)}
            />
          </div>

          <div className="space-y-6 border-t border-slate-200 pt-8">
            <PartnerRequestsModule
              requestType="affiliate"
              title="Requests for Affiliate Marketing"
              description="Review affiliate marketing requests and payment proofs. Approved businesses earn the Affiliate Partner badge."
              approvedLabel="Affiliate Partner"
              requests={affiliateRequests}
              filter={affiliateFilter}
              onFilterChange={setAffiliateFilter}
              loading={affiliateLoading}
              error={affiliateError}
              updatingId={updatingId}
              onReview={(item, status) => void handlePartnerReview(item, status)}
              onPreviewProof={item => void showPartnerProof(item)}
            />
          </div>
          </>
          )}

          {section === 'ads' && (
            <PartnerRequestsModule
              requestType="ads"
              title="Requests for Ads"
              description="Review business advertising requests and payment proofs. Approved businesses earn the Ads Partner badge."
              approvedLabel="Ads Partner"
              requests={adsRequests}
              filter={adsFilter}
              onFilterChange={setAdsFilter}
              loading={adsLoading}
              error={adsError}
              updatingId={updatingId}
              onReview={(item, status) => void handlePartnerReview(item, status)}
              onPreviewProof={item => void showPartnerProof(item)}
            />
          )}

          {section === 'affiliate' && (
            <PartnerRequestsModule
              requestType="affiliate"
              title="Requests for Affiliate Marketing"
              description="Review affiliate marketing requests and payment proofs. Approved businesses earn the Affiliate Partner badge."
              approvedLabel="Affiliate Partner"
              requests={affiliateRequests}
              filter={affiliateFilter}
              onFilterChange={setAffiliateFilter}
              loading={affiliateLoading}
              error={affiliateError}
              updatingId={updatingId}
              onReview={(item, status) => void handlePartnerReview(item, status)}
              onPreviewProof={item => void showPartnerProof(item)}
            />
          )}

          {section === 'blogs' && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-bold tracking-tight">Published blogs</h2>
                  <p className="mt-1 text-sm text-slate-500">Total number of blogs currently published on the website.</p>
                </div>
                <Link
                  to="/blogs"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Open Blogs page ↗
                </Link>
              </div>

              <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-2xl border border-violet-200 bg-white p-6 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">Total Published Blogs</p>
                  <p className="mt-2 font-display text-4xl font-bold text-slate-900">
                    {loading ? '…' : publishedBlogsCount}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">Live count of published articles on SGR Arena</p>
                </div>
              </section>

              {blogsError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{blogsError}</div>}

              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-bold">All Published Blogs</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Overview of articles published on the website.</p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                    {publishedBlogsCount} total
                  </span>
                </div>

                {loading ? (
                  <div className="p-10 text-center text-sm text-slate-500">Loading blogs…</div>
                ) : publishedBlogs.length === 0 ? (
                  <div className="p-12 text-center">
                    <p className="text-sm font-semibold text-slate-700">No published blogs yet</p>
                    <p className="mt-1 text-xs text-slate-500">Published blogs will appear here automatically.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left">
                      <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-5 py-3 font-semibold">Title</th>
                          <th className="px-5 py-3 font-semibold">Category</th>
                          <th className="px-5 py-3 font-semibold">Published date</th>
                          <th className="px-5 py-3 text-right font-semibold">Link</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {publishedBlogs.map(blog => (
                          <tr key={blog.id} className="hover:bg-slate-50/70">
                            <td className="px-5 py-4">
                              <p className="text-sm font-semibold text-slate-800">{blog.title}</p>
                            </td>
                            <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-600">{blog.category}</td>
                            <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">{formatDate(blog.createdAt)}</td>
                            <td className="whitespace-nowrap px-5 py-4 text-right">
                              <Link
                                to={`/blogs/${blog.id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-semibold text-violet-700 hover:underline"
                              >
                                View blog ↗
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
          {section === 'history' && (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-bold tracking-tight">User History</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Archived and previously registered Personal &amp; Business accounts, removal records, and reactivation controls.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-700">{registrations.length} total users</span>
                  <span className="rounded-full bg-rose-50 px-3 py-1 font-semibold text-rose-700">{removedUsersCount} removed</span>
                </div>
              </div>

              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <input
                    type="text"
                    value={historySearch}
                    onChange={event => setHistorySearch(event.target.value)}
                    placeholder="Search by name, business, or email…"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-violet-400"
                  />
                  <select
                    aria-label="Filter by account type"
                    value={historyTypeFilter}
                    onChange={event => setHistoryTypeFilter(event.target.value as HistoryTypeFilter)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-violet-400"
                  >
                    <option value="all">All account types</option>
                    <option value="personal">Personal</option>
                    <option value="business">Business</option>
                  </select>
                  <select
                    aria-label="Filter by account status"
                    value={historyStatusFilter}
                    onChange={event => setHistoryStatusFilter(event.target.value as HistoryStatusFilter)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-violet-400"
                  >
                    <option value="all">All statuses</option>
                    <option value="approved">Active</option>
                    <option value="removed">Removed</option>
                    <option value="rejected">Declined</option>
                    <option value="pending">Pending</option>
                  </select>
                  <select
                    aria-label="Sort user history"
                    value={historySort}
                    onChange={event => setHistorySort(event.target.value as HistorySort)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-violet-400"
                  >
                    <option value="reg_desc">Registration date (Newest)</option>
                    <option value="reg_asc">Registration date (Oldest)</option>
                    <option value="rem_desc">Removal date (Newest)</option>
                    <option value="rem_asc">Removal date (Oldest)</option>
                  </select>
                </div>
              </section>

              {historyError && (
                <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  <strong className="font-semibold">Audit log note:</strong> {historyError}
                </div>
              )}

              <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-bold">Registered &amp; Removed Users</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Original registration details and payment records are preserved safely.</p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                    {filteredHistory.length} records
                  </span>
                </div>

                {loading ? (
                  <div className="p-10 text-center text-sm text-slate-500">Loading user history…</div>
                ) : filteredHistory.length === 0 ? (
                  <div className="p-12 text-center">
                    <p className="text-sm font-semibold text-slate-700">No matching users found</p>
                    <p className="mt-1 text-xs text-slate-500">Adjust your search or filters to view other historical records.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1260px] text-left">
                      <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-5 py-3 font-semibold">User &amp; Email</th>
                          <th className="px-5 py-3 font-semibold">Account type</th>
                          <th className="px-5 py-3 font-semibold">Business details</th>
                          <th className="px-5 py-3 font-semibold">Original registration</th>
                          <th className="px-5 py-3 font-semibold">Previous status</th>
                          <th className="px-5 py-3 font-semibold">Current status</th>
                          <th className="px-5 py-3 font-semibold">Removal date</th>
                          <th className="px-5 py-3 font-semibold">Removed by</th>
                          <th className="px-5 py-3 font-semibold">Reason</th>
                          <th className="px-5 py-3 text-right font-semibold">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredHistory.map(item => (
                          <tr key={item.user_id} className="align-middle hover:bg-slate-50/70">
                            <td className="px-5 py-4">
                              <p className="text-sm font-semibold text-slate-800">{getDisplayName(item)}</p>
                              <p className="text-xs text-slate-500">{item.email}</p>
                            </td>
                            <td className="whitespace-nowrap px-5 py-4 text-xs capitalize text-slate-600">
                              {item.registration_type}
                            </td>
                            <td className="max-w-xs px-5 py-4">
                              {item.registration_type === 'business' ? (
                                <>
                                  <p className="text-xs font-semibold text-slate-700">{item.business_name || '—'}</p>
                                  {item.business_information && (
                                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{item.business_information}</p>
                                  )}
                                </>
                              ) : (
                                <span className="text-xs text-slate-400">Not applicable</span>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">
                              {formatDate(item.submitted_at)}
                            </td>
                            <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-600">
                              {item.previous_status ? getStatusLabel(item.previous_status) : '—'}
                            </td>
                            <td className="whitespace-nowrap px-5 py-4">
                              <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${statusClass[item.status]}`}>
                                {getStatusLabel(item.status)}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-5 py-4 text-xs text-slate-500">
                              {item.removed_at ? formatDate(item.removed_at) : '—'}
                            </td>
                            <td className="px-5 py-4 text-xs text-slate-600">
                              {item.removed_by_email || (item.removed_by ? 'Super Admin' : '—')}
                            </td>
                            <td className="max-w-xs px-5 py-4 text-xs text-slate-500">
                              {item.removal_reason || '—'}
                            </td>
                            <td className="whitespace-nowrap px-5 py-4 text-right">
                              {item.status === 'removed' ? (
                                <button
                                  type="button"
                                  disabled={updatingId !== null}
                                  onClick={() => {
                                    setReactivateError('');
                                    setReactivateTarget(item);
                                  }}
                                  className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
                                >
                                  Reactivate
                                </button>
                              ) : item.user_id !== user?.id ? (
                                <button
                                  type="button"
                                  disabled={updatingId !== null}
                                  onClick={() => {
                                    setRemoveError('');
                                    setRemoveReason('');
                                    setRemoveTarget(item);
                                  }}
                                  className="rounded-md border border-rose-200 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                                >
                                  Remove
                                </button>
                              ) : (
                                <span className="text-xs text-slate-400">You</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {historyEvents.length > 0 && (
                <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <div className="border-b border-slate-100 px-5 py-4">
                    <h3 className="text-sm font-bold">Audit Activity Log</h3>
                    <p className="mt-0.5 text-xs text-slate-500">Immutable history of account removal and reactivation events.</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left">
                      <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-5 py-3 font-semibold">Date</th>
                          <th className="px-5 py-3 font-semibold">Action</th>
                          <th className="px-5 py-3 font-semibold">User</th>
                          <th className="px-5 py-3 font-semibold">Status change</th>
                          <th className="px-5 py-3 font-semibold">Performed by</th>
                          <th className="px-5 py-3 font-semibold">Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {historyEvents.map(ev => (
                          <tr key={ev.id} className="hover:bg-slate-50/70">
                            <td className="whitespace-nowrap px-5 py-3 text-xs text-slate-500">{formatDate(ev.performed_at)}</td>
                            <td className="whitespace-nowrap px-5 py-3">
                              <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${ev.action === 'removed' ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-emerald-50 text-emerald-700 ring-emerald-200'}`}>
                                {ev.action === 'removed' ? 'Removed' : 'Reactivated'}
                              </span>
                            </td>
                            <td className="px-5 py-3 text-xs">
                              <p className="font-semibold text-slate-800">{ev.user_name || ev.user_email}</p>
                              <p className="text-slate-500">{ev.user_email} · {ev.registration_type}</p>
                            </td>
                            <td className="whitespace-nowrap px-5 py-3 text-xs text-slate-600">
                              {ev.previous_status || '—'} → {ev.new_status}
                            </td>
                            <td className="px-5 py-3 text-xs text-slate-600">{ev.performed_by_email || 'Super Admin'}</td>
                            <td className="max-w-xs px-5 py-3 text-xs text-slate-500">{ev.reason || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>

      {removeTarget && (
        <div role="presentation" onClick={() => { if (!updatingId) setRemoveTarget(null); }} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="remove-user-modal-title" onClick={event => event.stopPropagation()} className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 id="remove-user-modal-title" className="font-display text-lg font-bold text-slate-900">Remove User</h2>
              <p className="mt-1 text-xs text-slate-500">
                This safely deactivates the account and moves it to User History. Original registration and payment records will be preserved.
              </p>
            </div>
            <div className="space-y-4 px-5 py-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <p><span className="font-semibold text-slate-600">Name:</span> <span className="font-semibold text-slate-900">{getDisplayName(removeTarget)}</span></p>
                <p><span className="font-semibold text-slate-600">Email:</span> <span className="text-slate-900">{removeTarget.email}</span></p>
                <p><span className="font-semibold text-slate-600">Account type:</span> <span className="capitalize text-slate-900">{removeTarget.registration_type}</span></p>
              </div>
              {removeTarget.registration_type === 'business' && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] leading-relaxed text-amber-800">
                  Active Ads Partner / Affiliate Partner statuses and badges for this business account will be revoked immediately.
                </p>
              )}
              <div>
                <label htmlFor="removal-reason" className="mb-1 block text-xs font-semibold text-slate-700">
                  Removal reason <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="removal-reason"
                  rows={3}
                  value={removeReason}
                  onChange={event => setRemoveReason(event.target.value)}
                  placeholder="Enter reason for deactivating this account…"
                  className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-rose-400"
                />
              </div>
              {removeError && (
                <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                  {removeError}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                disabled={updatingId !== null}
                onClick={() => setRemoveTarget(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={updatingId !== null}
                onClick={() => void confirmRemoveUser()}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {updatingId === removeTarget.user_id ? 'Removing…' : 'Confirm Remove User'}
              </button>
            </div>
          </section>
        </div>
      )}

      {reactivateTarget && (
        <div role="presentation" onClick={() => { if (!updatingId) setReactivateTarget(null); }} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="reactivate-user-modal-title" onClick={event => event.stopPropagation()} className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 id="reactivate-user-modal-title" className="font-display text-lg font-bold text-slate-900">Reactivate User Account</h2>
              <p className="mt-1 text-xs text-slate-500">
                Restore login and member access for this previously removed account.
              </p>
            </div>
            <div className="space-y-4 px-5 py-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <p><span className="font-semibold text-slate-600">Name:</span> <span className="font-semibold text-slate-900">{getDisplayName(reactivateTarget)}</span></p>
                <p><span className="font-semibold text-slate-600">Email:</span> <span className="text-slate-900">{reactivateTarget.email}</span></p>
                <p><span className="font-semibold text-slate-600">Account type:</span> <span className="capitalize text-slate-900">{reactivateTarget.registration_type}</span></p>
              </div>
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] leading-relaxed text-amber-800">
                Previous Ads Partner / Affiliate Partner approvals and badges will <strong>not</strong> be restored automatically. The user must apply again and be re-approved.
              </p>
              {reactivateError && (
                <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                  {reactivateError}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                disabled={updatingId !== null}
                onClick={() => setReactivateTarget(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={updatingId !== null}
                onClick={() => void confirmReactivateUser()}
                className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {updatingId === reactivateTarget.user_id ? 'Reactivating…' : 'Confirm Reactivate'}
              </button>
            </div>
          </section>
        </div>
      )}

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
