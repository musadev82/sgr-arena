import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { phones, type Phone } from '../data/phones';
import { type Blog } from '../data/blogs';
import PhoneCard from '../components/PhoneCard';
import BlogCard from '../components/blogs/BlogCard';
import { useAuth } from '../context/AuthContext';
import { fetchPublishedBlogsByAuthor } from '../lib/blogsService';
import { getUserRegistration, type UserRegistration } from '../lib/registrations';
import {
  formatPKR,
  getLatestPartnerRequest,
  getMyPartnerRequests,
  getPartnerFeeAmount,
  type PartnerRequest,
  type PartnerRequestType,
} from '../lib/partnerRequests';
import PartnerRequestModal from '../components/PartnerRequestModal';

export default function Profile() {
  const { user, signOut } = useAuth();
  const [activeTab, setActiveTab] = useState('Favorites');
  const [editing, setEditing] = useState(false);
  const [publishedBlogs, setPublishedBlogs] = useState<Blog[]>([]);
  const [blogsLoading, setBlogsLoading] = useState(true);
  const [blogsError, setBlogsError] = useState('');
  const [registration, setRegistration] = useState<UserRegistration | null>(null);
  const [partnerRequests, setPartnerRequests] = useState<PartnerRequest[]>([]);
  const [partnerError, setPartnerError] = useState('');
  const [partnerNotice, setPartnerNotice] = useState('');
  const [openPartnerModal, setOpenPartnerModal] = useState<PartnerRequestType | null>(null);
  const accountName = user?.user_metadata?.full_name || 'SGR Arena User';
  const [profile, setProfile] = useState({ name: accountName, email: user?.email || '', bio: user?.user_metadata?.bio || 'No bio added yet.' });
  const [draft, setDraft] = useState(profile);

  const favoritePhones: Phone[] = [];
  const savedComparisons: Array<{ id: number; phones: typeof phones }> = [];

  useEffect(() => {
    const userId = user?.id;
    if (!userId) {
      setPublishedBlogs([]);
      setBlogsLoading(false);
      setBlogsError('');
      return;
    }

    let active = true;
    setBlogsLoading(true);
    setBlogsError('');
    fetchPublishedBlogsByAuthor(userId, user)
      .then(blogs => {
        if (active) setPublishedBlogs(blogs);
      })
      .catch(error => {
        if (active) setBlogsError(error instanceof Error ? error.message : 'Could not load your blogs.');
      })
      .finally(() => {
        if (active) setBlogsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    const userId = user?.id;
    if (!userId) {
      setRegistration(null);
      setPartnerRequests([]);
      setPartnerError('');
      return;
    }

    let active = true;
    getUserRegistration(userId)
      .then(async data => {
        if (!active) return;
        setRegistration(data);
        if (data?.registration_type === 'business') {
          try {
            const requests = await getMyPartnerRequests(userId);
            if (active) {
              setPartnerRequests(requests);
              setPartnerError('');
            }
          } catch (error) {
            if (active) {
              setPartnerError(error instanceof Error ? error.message : 'Unable to load partner request status.');
            }
          }
        }
      })
      .catch(() => {
        if (active) setRegistration(null);
      });

    return () => {
      active = false;
    };
  }, [user?.id]);

  const isBusinessAccount = registration?.registration_type === 'business';
  const adsRequest = getLatestPartnerRequest(partnerRequests, 'ads');
  const affiliateRequest = getLatestPartnerRequest(partnerRequests, 'affiliate');
  const isAdsPartner = adsRequest?.status === 'approved';
  const isAffiliatePartner = affiliateRequest?.status === 'approved';

  function handlePartnerRequestSubmitted(created: PartnerRequest) {
    setPartnerRequests(current => [created, ...current.filter(item => item.id !== created.id)]);
    setOpenPartnerModal(null);
    setPartnerError('');
    const fee = formatPKR(created.payment_amount ?? getPartnerFeeAmount(created.request_type));
    setPartnerNotice(
      created.request_type === 'ads'
        ? `Your Request for Ads (${fee}) has been saved and sent to the Super Admin panel for approval.`
        : `Your Request for Affiliate Marketing (${fee}) has been saved and sent to the Super Admin panel for approval.`,
    );
  }

  function saveProfile() {
    setProfile(draft);
    setEditing(false);
  }

  async function handleLogout() {
    const { error } = await signOut();
    if (!error) window.location.assign('/login');
  }

  const tabs = ['Favorites', 'Comparisons', 'Post Blog', 'Reviews'];

  return (
    <div className="max-w-5xl mx-auto px-4 py-6">
      {/* Profile header */}
      <div className="bg-surface rounded-xl border border-edge p-6 mb-6">
        <div className="flex items-start gap-5">
          <div className="w-16 h-16 rounded-full bg-primary text-white text-2xl font-bold font-display flex items-center justify-center shrink-0">
            {profile.name[0]}
          </div>
          <div className="flex-1 min-w-0">
            {editing ? (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-ink mb-1 block">Name</label>
                  <input value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} className="w-full text-sm border border-edge rounded-md px-3 py-2 bg-bg focus:outline-none focus:border-primary" />
                </div>
                <div>
                  <label className="text-xs font-medium text-ink mb-1 block">Email</label>
                  <input value={draft.email} onChange={e => setDraft(d => ({ ...d, email: e.target.value }))} className="w-full text-sm border border-edge rounded-md px-3 py-2 bg-bg focus:outline-none focus:border-primary" />
                </div>
                <div>
                  <label className="text-xs font-medium text-ink mb-1 block">Bio</label>
                  <textarea value={draft.bio} onChange={e => setDraft(d => ({ ...d, bio: e.target.value }))} rows={2} className="w-full text-sm border border-edge rounded-md px-3 py-2 bg-bg focus:outline-none focus:border-primary resize-none" />
                </div>
                <div className="flex gap-2">
                  <button onClick={saveProfile} className="px-4 py-2 bg-primary text-white text-xs font-semibold rounded-lg hover:bg-primary-dark transition-colors">Save</button>
                  <button onClick={() => { setEditing(false); setDraft(profile); }} className="px-4 py-2 border border-edge text-xs text-muted rounded-lg hover:border-primary hover:text-primary transition-colors">Cancel</button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-xl font-bold text-ink">{profile.name}</h1>
                  {isAdsPartner && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-light px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                      <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                        <path fillRule="evenodd" d="M16.403 12.652a3 3 0 000-5.304 3 3 0 00-3.75-3.751 3 3 0 00-5.305 0 3 3 0 00-3.751 3.75 3 3 0 000 5.305 3 3 0 003.75 3.751 3 3 0 005.305 0 3 3 0 003.751-3.75zm-2.546-4.46a.75.75 0 00-1.214-.883l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z" clipRule="evenodd" />
                      </svg>
                      Ads Partner
                    </span>
                  )}
                  {isAffiliatePartner && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success-light px-2.5 py-0.5 text-[11px] font-semibold text-success">
                      <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                        <path fillRule="evenodd" d="M16.403 12.652a3 3 0 000-5.304 3 3 0 00-3.75-3.751 3 3 0 00-5.305 0 3 3 0 00-3.751 3.75 3 3 0 000 5.305 3 3 0 003.75 3.751 3 3 0 005.305 0 3 3 0 003.751-3.75zm-2.546-4.46a.75.75 0 00-1.214-.883l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z" clipRule="evenodd" />
                      </svg>
                      Affiliate Partner
                    </span>
                  )}
                </div>
                <p className="text-sm text-muted mt-0.5">{profile.email}</p>
                <p className="text-sm text-ink mt-1">{profile.bio}</p>
                <div className="flex items-center gap-4 mt-3 text-xs text-muted">
                  <span><span className="font-bold text-ink">0</span> Reviews</span>
                  <span><span className="font-bold text-ink">0</span> Posts</span>
                  <span><span className="font-bold text-ink">0</span> Favorites</span>
                </div>
                {isBusinessAccount && (
                  <div className="mt-4 space-y-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={adsRequest?.status === 'pending' || adsRequest?.status === 'approved'}
                        onClick={() => {
                          setPartnerNotice('');
                          setOpenPartnerModal('ads');
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                          isAdsPartner
                            ? 'border border-primary/30 bg-primary-light text-primary cursor-default'
                            : adsRequest?.status === 'pending'
                              ? 'border border-amber-200 bg-amber-50 text-amber-700 cursor-not-allowed'
                              : 'bg-primary text-white hover:bg-primary-dark'
                        }`}
                      >
                        {isAdsPartner
                          ? 'Ads Partner ✓'
                          : adsRequest?.status === 'pending'
                            ? 'Ads Request Pending'
                            : 'Register for ads'}
                      </button>
                      <button
                        type="button"
                        disabled={affiliateRequest?.status === 'pending' || affiliateRequest?.status === 'approved'}
                        onClick={() => {
                          setPartnerNotice('');
                          setOpenPartnerModal('affiliate');
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                          isAffiliatePartner
                            ? 'border border-success/30 bg-success-light text-success cursor-default'
                            : affiliateRequest?.status === 'pending'
                              ? 'border border-amber-200 bg-amber-50 text-amber-700 cursor-not-allowed'
                              : 'border border-primary bg-primary-light text-primary hover:bg-primary hover:text-white'
                        }`}
                      >
                        {isAffiliatePartner
                          ? 'Affiliate Partner ✓'
                          : affiliateRequest?.status === 'pending'
                            ? 'Affiliate Request Pending'
                            : 'Register for affiliate marketing'}
                      </button>
                    </div>
                    {(adsRequest?.status === 'rejected' || affiliateRequest?.status === 'rejected') && (
                      <p className="text-[11px] text-danger">
                        {adsRequest?.status === 'rejected' && 'Your previous ads request was declined. You may resubmit. '}
                        {affiliateRequest?.status === 'rejected' && 'Your previous affiliate marketing request was declined. You may resubmit.'}
                      </p>
                    )}
                    {partnerNotice && (
                      <p role="status" className="rounded-lg bg-success-light px-3 py-2 text-xs text-success">
                        {partnerNotice}
                      </p>
                    )}
                    {partnerError && (
                      <p role="alert" className="rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-xs text-danger">
                        {partnerError}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          {!editing && (
            <div className="flex gap-2 shrink-0">
              <button onClick={() => setEditing(true)} className="px-3 py-2 border border-edge text-xs text-muted rounded-lg hover:border-primary hover:text-primary transition-colors flex items-center gap-1">
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                Edit Profile
              </button>
              <button onClick={handleLogout} className="px-3 py-2 border border-edge text-xs text-muted rounded-lg hover:border-danger hover:text-danger transition-colors">
                Logout
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-edge mb-6">
        <div className="flex gap-1">
          {tabs.map(tab => (
            <button key={tab} onClick={() => setActiveTab(tab)} className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${activeTab === tab ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink'}`}>
              {tab}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'Favorites' && (
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display font-semibold text-ink">Favorite Phones</h2>
            <Link to="/phones" className="text-xs text-primary hover:underline">Browse phones →</Link>
          </div>
          {favoritePhones.length === 0 ? (
            <div className="bg-surface rounded-lg border border-edge p-12 text-center">
              <p className="text-muted text-sm">No favorite phones yet.</p>
              <Link to="/phones" className="text-xs text-primary hover:underline mt-2 inline-block">Browse phones →</Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
              {favoritePhones.map(phone => <PhoneCard key={phone.id} phone={phone} />)}
            </div>
          )}
        </div>
      )}

      {activeTab === 'Comparisons' && (
        <div>
          <h2 className="font-display font-semibold text-ink mb-4">Saved Comparisons</h2>
          <div className="space-y-3">
            {savedComparisons.map(comp => (
              <Link key={comp.id} to={`/compare?phones=${comp.phones.map(p => p.slug).join(',')}`} className="flex items-center gap-3 bg-surface rounded-lg border border-edge p-4 hover:border-primary/40 transition-all block">
                <div className="flex items-center gap-3">
                  {comp.phones.map((p, i) => (
                    <div key={p.id} className="flex items-center gap-2">
                      {i > 0 && <span className="text-xs text-muted font-bold">VS</span>}
                      <img src={p.image} alt={p.name} className="w-10 h-12 object-cover rounded bg-bg" />
                      <div>
                        <p className="text-xs font-semibold text-ink">{p.brand} {p.name}</p>
                        <p className="text-xs text-primary">{p.priceDisplay}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <span className="ml-auto text-xs text-primary">View →</span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'Post Blog' && (
        <div>
          <h2 className="font-display font-semibold text-ink mb-4">My Published Blogs</h2>
          {blogsLoading ? (
            <div className="bg-surface rounded-lg border border-edge p-12 text-center">
              <p className="text-muted text-sm">Loading your blogs...</p>
            </div>
          ) : blogsError ? (
            <div className="bg-surface rounded-lg border border-danger/20 p-6 text-center">
              <p className="text-danger text-sm">{blogsError}</p>
            </div>
          ) : publishedBlogs.length === 0 ? (
            <div className="bg-surface rounded-lg border border-edge p-12 text-center">
              <p className="text-muted text-sm">Your first blog starts here!</p>
              <Link to="/blogs/create" className="mt-4 inline-flex rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-dark">
                Write Your First Blog
              </Link>
            </div>
          ) : (
            <>
              <Link to="/blogs/create" className="mb-4 inline-flex rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-primary-dark">
                Post Blog
              </Link>
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {publishedBlogs.map(blog => <BlogCard key={blog.id} blog={blog} />)}
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'Reviews' && (
        <div>
          <h2 className="font-display font-semibold text-ink mb-4">My Reviews</h2>
          <div className="bg-surface rounded-lg border border-edge p-12 text-center">
            <p className="text-muted text-sm">No reviews written yet.</p>
            <Link to="/phones" className="text-xs text-primary hover:underline mt-2 inline-block">Start reviewing phones →</Link>
          </div>
        </div>
      )}

      {openPartnerModal && user && (
        <PartnerRequestModal
          requestType={openPartnerModal}
          userId={user.id}
          defaultBusinessName={registration?.business_name}
          defaultEmail={registration?.email || user.email}
          defaultBusinessInformation={registration?.business_information}
          onClose={() => setOpenPartnerModal(null)}
          onSubmitted={handlePartnerRequestSubmitted}
        />
      )}
    </div>
  );
}
