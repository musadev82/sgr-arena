import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { communityPosts, phones } from '../data/phones';
import { useAuth } from '../context/AuthContext';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';

type Reply = {
  id: string;
  userId: string | null;
  author: string;
  content: string;
  createdAt: string;
};

type Discussion = {
  id: string;
  userId: string | null;
  title: string;
  content: string;
  category: string;
  phoneName: string | null;
  createdAt: string;
  author: string;
  avatar: string;
  likes: number;
  hasVoted: boolean;
  replies: Reply[];
  isSample: boolean;
};

type QuestionRow = {
  id: string;
  user_id: string;
  title: string;
  content: string;
  category: string;
  phone_name: string | null;
  created_at: string;
};

type ReplyRow = {
  id: string;
  question_id: string;
  user_id: string;
  content: string;
  created_at: string;
};

type VoteSummary = {
  question_id: string;
  vote_count: number;
  has_voted: boolean;
};

const CATEGORIES = ['All', 'Buying Advice', 'Samsung', 'Apple', 'Camera', 'Battery', 'Gaming', 'Price', 'Xiaomi', 'Comparisons', 'Android'];
const SAMPLE_REPLIES: Record<string, Array<{ author: string; content: string; date: string }>> = {
  c1: [
    { author: 'MobileMira', content: 'I upgraded last month. The camera and AI tools are better, but I would wait another generation unless you get a strong trade-in deal.', date: 'September 16, 2026' },
    { author: 'ArunTech', content: 'Battery life feels a little better for me. The S Pen changes are nice, not a must-have.', date: 'September 17, 2026' },
  ],
  c2: [
    { author: 'ShutterbugSam', content: 'Pixel is more consistent for quick portraits; the iPhone gives me more natural-looking video and skin tones.', date: 'September 15, 2026' },
    { author: 'NishaClicks', content: 'Try both in low light if that is part of your street photography. The difference is more obvious there.', date: 'September 16, 2026' },
  ],
  c3: [
    { author: 'PixelFan', content: 'Same here, around seven hours on Wi-Fi. 5G and navigation bring it down quite a bit.', date: 'September 15, 2026' },
  ],
  c4: [
    { author: 'AppleDaily', content: 'The zoom is the biggest upgrade. If your 14 is still healthy, I would only switch if you take lots of photos.', date: 'September 13, 2026' },
    { author: 'MayaK', content: 'Camera Control took me a week to get used to, but I use it all the time now.', date: 'September 14, 2026' },
  ],
  c5: [
    { author: 'GameBench', content: 'It runs demanding games well, but expect some warmth during longer sessions. A case makes it more noticeable.', date: 'September 12, 2026' },
  ],
  c6: [
    { author: 'BudgetFirst', content: 'I would shortlist the Pixel 9a and OnePlus 13R, then compare local warranty and storage prices before choosing.', date: 'September 11, 2026' },
    { author: 'SanaReviews', content: 'If battery matters most, check independent battery tests for the exact regional variant.', date: 'September 12, 2026' },
  ],
  c7: [
    { author: 'HyperOSDaily', content: 'Mine has been smooth so far. I still get occasional extra notifications from preinstalled apps, but they can be disabled.', date: 'September 10, 2026' },
  ],
  c8: [
    { author: 'LongTermUser', content: 'For five years of use I would compare update commitments and repair options in your area. Both are great phones, but ecosystem matters too.', date: 'September 9, 2026' },
    { author: 'CameraFanPK', content: 'iPhone for video and long support; Samsung if you want more zoom flexibility and Android customization.', date: 'September 10, 2026' },
  ],
};

const SAMPLE_DISCUSSIONS: Discussion[] = communityPosts.map((post) => ({
  id: post.id,
  userId: null,
  title: post.title,
  content: post.content,
  category: post.topic,
  phoneName: null,
  createdAt: new Date(post.date).toISOString(),
  author: post.author,
  avatar: post.avatar,
  likes: post.likes,
  hasVoted: false,
  replies: (SAMPLE_REPLIES[post.id] ?? []).map((reply, index) => ({
    id: `${post.id}-reply-${index}`,
    userId: null,
    author: reply.author,
    content: reply.content,
    createdAt: new Date(reply.date).toISOString(),
  })),
  isSample: true,
}));

function getAuthorName(userId: string, currentUserId: string | undefined, fullName: string | undefined, email: string | undefined) {
  if (userId === currentUserId) return fullName || email || 'SGR Arena member';
  return 'SGR Arena member';
}

function getInitials(name: string) {
  return name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('') || 'SG';
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently';
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') return error.message;
  return 'Something went wrong. Please try again.';
}

export default function Community() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const handledIntent = useRef(false);
  const [discussions, setDiscussions] = useState<Discussion[]>(SAMPLE_DISCUSSIONS);
  const [activeSection, setActiveSection] = useState('Trending');
  const [activeCategory, setActiveCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [questionOpen, setQuestionOpen] = useState(false);
  const [question, setQuestion] = useState({ title: '', content: '', category: 'Buying Advice', phoneName: '' });
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [savingQuestion, setSavingQuestion] = useState(false);
  const [replyingTo, setReplyingTo] = useState('');
  const [votingOn, setVotingOn] = useState('');

  async function loadDiscussions() {
    if (!isSupabaseConfigured) {
      setLoading(false);
      setLoadError('Member discussions are unavailable right now. Existing discussions are still shown.');
      return;
    }

    try {
      const client = getSupabaseClient();
      const { data: questionData, error: questionError } = await client
        .from('community_questions')
        .select('id,user_id,title,content,category,phone_name,created_at')
        .eq('status', 'published')
        .order('created_at', { ascending: false });
      if (questionError) throw questionError;

      const rows = (questionData ?? []) as QuestionRow[];
      if (rows.length === 0) {
        setDiscussions((current) => current.filter((discussion) => discussion.isSample));
        setLoadError('');
        return;
      }

      const ids = rows.map((row) => row.id);
      const [replyResponse, voteResponse] = await Promise.all([
        client.from('community_replies').select('id,question_id,user_id,content,created_at').in('question_id', ids).order('created_at'),
        client.rpc('get_community_vote_counts', { question_ids: ids }),
      ]);
      if (replyResponse.error) throw replyResponse.error;
      if (voteResponse.error) throw voteResponse.error;

      const replyRows = (replyResponse.data ?? []) as ReplyRow[];
      const votes = (voteResponse.data ?? []) as VoteSummary[];
      const fullName = typeof user?.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : undefined;
      const email = user?.email;
      const realDiscussions = rows.map((row): Discussion => ({
        id: row.id,
        userId: row.user_id,
        title: row.title,
        content: row.content,
        category: row.category,
        phoneName: row.phone_name,
        createdAt: row.created_at,
        author: getAuthorName(row.user_id, user?.id, fullName, email),
        avatar: getInitials(getAuthorName(row.user_id, user?.id, fullName, email)),
        likes: Number(votes.find((vote) => vote.question_id === row.id)?.vote_count ?? 0),
        hasVoted: Boolean(votes.find((vote) => vote.question_id === row.id)?.has_voted),
        replies: replyRows.filter((reply) => reply.question_id === row.id).map((reply) => {
          const author = getAuthorName(reply.user_id, user?.id, fullName, email);
          return {
            id: reply.id,
            userId: reply.user_id,
            author,
            content: reply.content,
            createdAt: reply.created_at,
          };
        }),
        isSample: false,
      }));
      setDiscussions((current) => [...current.filter((discussion) => discussion.isSample), ...realDiscussions]);
      setLoadError('');
    } catch (error) {
      setLoadError(`${errorMessage(error)} Existing discussions are still shown.`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDiscussions();
  }, [user?.id]);

  useEffect(() => {
    const intent = searchParams.get('intent');
    const id = searchParams.get('id');
    if (!intent) {
      handledIntent.current = false;
      return;
    }
    if (!user || handledIntent.current) return;

    const discussion = id ? discussions.find((item) => item.id === id) : undefined;
    if (intent === 'vote' && !discussion && loading) return;
    handledIntent.current = true;

    if (intent === 'ask') {
      setQuestionOpen(true);
    } else if (intent === 'reply' && id) {
      setExpandedIds((current) => current.includes(id) ? current : [...current, id]);
    } else if (intent === 'vote' && id) {
      if (discussion) void handleVote(discussion);
    }

    setSearchParams({}, { replace: true });
  }, [user, searchParams, discussions]);

  function requireSignIn(intent: 'ask' | 'reply' | 'vote', id?: string) {
    const query = new URLSearchParams({ intent });
    if (id) query.set('id', id);
    navigate('/login', { state: { from: `/community?${query.toString()}` } });
  }

  const filteredDiscussions = useMemo(() => {
    const query = search.trim().toLowerCase();
    return discussions
      .filter((discussion) => activeCategory === 'All' || discussion.category.toLowerCase() === activeCategory.toLowerCase())
      .filter((discussion) => !query || [discussion.title, discussion.content, discussion.author, discussion.category, discussion.phoneName ?? ''].some((value) => value.toLowerCase().includes(query)))
      .filter((discussion) => activeSection !== 'Unanswered' || discussion.replies.length === 0)
      .sort((left, right) => activeSection === 'Trending'
        ? (right.likes + right.replies.length * 2) - (left.likes + left.replies.length * 2)
        : Date.parse(right.createdAt) - Date.parse(left.createdAt));
  }, [discussions, activeCategory, search, activeSection]);

  function toggleReplies(id: string) {
    setExpandedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  async function submitQuestion(event: React.FormEvent) {
    event.preventDefault();
    setActionError('');
    if (!user) {
      requireSignIn('ask');
      return;
    }

    const title = question.title.trim();
    const content = question.content.trim();
    if (title.length < 10 || title.length > 140) {
      setActionError('Question title must be between 10 and 140 characters.');
      return;
    }
    if (content.length < 20 || content.length > 4000) {
      setActionError('Description must be between 20 and 4,000 characters.');
      return;
    }

    setSavingQuestion(true);
    try {
      const { data, error } = await getSupabaseClient()
        .from('community_questions')
        .insert({
          user_id: user.id,
          title,
          content,
          category: question.category,
          phone_name: question.phoneName || null,
        })
        .select('id,user_id,title,content,category,phone_name,created_at')
        .single();
      if (error) throw error;

      const row = data as QuestionRow;
      const author = getAuthorName(row.user_id, user.id, typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : undefined, user.email);
      const newDiscussion: Discussion = {
        id: row.id,
        userId: row.user_id,
        title: row.title,
        content: row.content,
        category: row.category,
        phoneName: row.phone_name,
        createdAt: row.created_at,
        author,
        avatar: getInitials(author),
        likes: 0,
        hasVoted: false,
        replies: [],
        isSample: false,
      };
      setDiscussions((current) => [newDiscussion, ...current]);
      setQuestion({ title: '', content: '', category: 'Buying Advice', phoneName: '' });
      setQuestionOpen(false);
      setActiveSection('Latest');
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setSavingQuestion(false);
    }
  }

  async function submitReply(discussion: Discussion) {
    setActionError('');
    if (!user) {
      requireSignIn('reply', discussion.id);
      return;
    }
    const content = (replyDrafts[discussion.id] ?? '').trim();
    if (!content || content.length > 1500) {
      setActionError('Replies must contain 1 to 1,500 characters.');
      return;
    }

    setReplyingTo(discussion.id);
    try {
      const { data, error } = await getSupabaseClient()
        .from('community_replies')
        .insert({ question_id: discussion.id, user_id: user.id, content })
        .select('id,question_id,user_id,content,created_at')
        .single();
      if (error) throw error;

      const row = data as ReplyRow;
      const author = user.user_metadata?.full_name || user.email || 'SGR Arena member';
      setDiscussions((current) => current.map((item) => item.id === discussion.id
        ? { ...item, replies: [...item.replies, { id: row.id, userId: row.user_id, author, content: row.content, createdAt: row.created_at }] }
        : item));
      setReplyDrafts((current) => ({ ...current, [discussion.id]: '' }));
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setReplyingTo('');
    }
  }

  async function handleVote(discussion: Discussion) {
    if (votingOn === discussion.id) return;
    setActionError('');
    if (!user) {
      requireSignIn('vote', discussion.id);
      return;
    }

    if (discussion.isSample) return;

    setVotingOn(discussion.id);
    try {
      const client = getSupabaseClient();
      const result = discussion.hasVoted
        ? await client.from('community_votes').delete().eq('question_id', discussion.id).eq('user_id', user.id)
        : await client.from('community_votes').insert({ question_id: discussion.id, user_id: user.id });
      if (result.error) {
        if (result.error.code === '23505') {
          setDiscussions((current) => current.map((item) => item.id === discussion.id ? { ...item, hasVoted: true } : item));
          setActionError('You have already upvoted this question.');
          return;
        }
        throw result.error;
      }

      setDiscussions((current) => current.map((item) => item.id === discussion.id
        ? { ...item, hasVoted: !discussion.hasVoted, likes: item.likes + (discussion.hasVoted ? -1 : 1) }
        : item));
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setVotingOn('');
    }
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 md:py-8">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink md:text-3xl">Ask the Community</h1>
          <p className="mt-1 text-sm text-muted">Get advice, compare phones, and share what you’ve learned.</p>
        </div>
        <button type="button" onClick={() => user ? setQuestionOpen(true) : requireSignIn('ask')} className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark sm:w-auto">
          + Ask a Question
        </button>
      </header>

      {(loadError || actionError) && (
        <div className="mb-4 rounded-lg border border-warning/40 bg-warning-light/50 px-4 py-3 text-sm text-ink" role="status">
          {actionError || loadError}
          {actionError && <button type="button" onClick={() => setActionError('')} className="ml-3 font-semibold text-primary">Dismiss</button>}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        <section className="min-w-0 lg:col-span-3" aria-label="Community discussions">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row">
            <label className="relative flex-1">
              <span className="sr-only">Search discussions</span>
              <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="11" cy="11" r="7" strokeWidth="2" /><path d="m16 16 4 4" strokeWidth="2" strokeLinecap="round" /></svg>
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search discussions, phones, or topics..." className="w-full rounded-lg border border-edge bg-surface py-2.5 pl-9 pr-3 text-sm text-ink outline-none transition-colors focus:border-primary" />
            </label>
            <select aria-label="Filter by category" value={activeCategory} onChange={(event) => setActiveCategory(event.target.value)} className="rounded-lg border border-edge bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-primary">
              {CATEGORIES.map((category) => <option key={category}>{category}</option>)}
            </select>
          </div>

          <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-edge" aria-label="Sort discussions">
            {['Trending', 'Latest', 'Unanswered'].map((section) => (
              <button key={section} type="button" onClick={() => setActiveSection(section)} className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium transition-colors ${activeSection === section ? 'border-primary text-primary' : 'border-transparent text-muted hover:text-ink'}`}>
                {section}
              </button>
            ))}
          </nav>

          <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
            {CATEGORIES.filter((category) => category !== 'All').map((category) => (
              <button key={category} type="button" onClick={() => setActiveCategory(activeCategory === category ? 'All' : category)} className={`whitespace-nowrap rounded-full px-3 py-1 text-xs transition-colors ${activeCategory === category ? 'bg-primary text-white' : 'border border-edge text-muted hover:border-primary hover:text-primary'}`}>
                {category}
              </button>
            ))}
          </div>

          {loading && <p className="mb-3 text-xs text-muted" aria-live="polite">Checking for new discussions…</p>}
          <div className="space-y-3">
            {filteredDiscussions.map((discussion) => {
              const isExpanded = expandedIds.includes(discussion.id);
              return (
                <article key={discussion.id} className="rounded-xl border border-edge bg-surface p-4 md:p-5">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{discussion.avatar}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-sm font-semibold text-ink">{discussion.author}</span>
                        <span className="text-xs text-muted">{formatDate(discussion.createdAt)}</span>
                        <span className="rounded-full border border-edge bg-bg px-2 py-0.5 text-[10px] text-muted">{discussion.category}</span>
                      </div>
                      <h2 className="mt-2 font-display text-base font-semibold leading-snug text-ink md:text-lg">{discussion.title}</h2>
                      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-muted">{discussion.content}</p>
                      {discussion.phoneName && <p className="mt-2 text-xs text-muted">Phone: <span className="font-medium text-ink">{discussion.phoneName}</span></p>}

                      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-edge pt-3">
                        {discussion.isSample ? (
                          <span className="flex items-center gap-1.5 text-xs text-muted"><span aria-hidden="true" className="text-base leading-none">↑</span>Upvotes · {discussion.likes}</span>
                        ) : (
                          <button type="button" disabled={votingOn === discussion.id} onClick={() => void handleVote(discussion)} aria-pressed={discussion.hasVoted} className={`flex items-center gap-1.5 text-xs transition-colors disabled:opacity-50 ${discussion.hasVoted ? 'font-semibold text-primary' : 'text-muted hover:text-primary'}`}>
                            <span aria-hidden="true" className="text-base leading-none">↑</span>
                            {discussion.hasVoted ? 'Upvoted' : 'Upvote'} · {discussion.likes}
                          </button>
                        )}
                        <button type="button" onClick={() => toggleReplies(discussion.id)} aria-expanded={isExpanded} className="text-xs text-muted transition-colors hover:text-primary">
                          {isExpanded ? 'Hide replies' : `View ${discussion.replies.length} ${discussion.replies.length === 1 ? 'reply' : 'replies'}`}
                        </button>
                        {!discussion.isSample && (
                          <button type="button" onClick={() => user ? (setExpandedIds((current) => current.includes(discussion.id) ? current : [...current, discussion.id])) : requireSignIn('reply', discussion.id)} className="ml-auto text-xs font-semibold text-primary hover:text-primary-dark">
                            Reply
                          </button>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="mt-4 space-y-3">
                          {discussion.replies.length > 0 ? discussion.replies.map((reply) => (
                            <div key={reply.id} className="ml-2 border-l-2 border-edge pl-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-semibold text-ink">{reply.author}</span>
                                <span className="text-[11px] text-muted">{formatDate(reply.createdAt)}</span>
                              </div>
                              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-muted">{reply.content}</p>
                            </div>
                          )) : <p className="text-xs text-muted">No replies yet. Be the first to help.</p>}

                          {user && !discussion.isSample ? (
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <label className="sr-only" htmlFor={`reply-${discussion.id}`}>Write a reply</label>
                              <input id={`reply-${discussion.id}`} value={replyDrafts[discussion.id] ?? ''} maxLength={1500} onChange={(event) => setReplyDrafts((current) => ({ ...current, [discussion.id]: event.target.value }))} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void submitReply(discussion); } }} placeholder="Share a helpful reply..." className="min-w-0 flex-1 rounded-md border border-edge bg-bg px-3 py-2 text-sm outline-none focus:border-primary" />
                              <button type="button" disabled={replyingTo === discussion.id} onClick={() => void submitReply(discussion)} className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-dark disabled:opacity-50">
                                {replyingTo === discussion.id ? 'Sending…' : 'Reply'}
                              </button>
                            </div>
                          ) : !user && !discussion.isSample ? (
                            <button type="button" onClick={() => requireSignIn('reply', discussion.id)} className="text-xs font-semibold text-primary hover:underline">Sign in to reply</button>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
            {!filteredDiscussions.length && (
              <div className="rounded-xl border border-edge bg-surface px-5 py-12 text-center">
                <h2 className="font-display font-semibold text-ink">No discussions found</h2>
                <p className="mt-1 text-sm text-muted">Try a different search or category.</p>
              </div>
            )}
          </div>
        </section>

        <aside className="space-y-4">
          <section className="rounded-xl border border-edge bg-surface p-4">
            <h2 className="mb-2 font-display text-sm font-semibold text-ink">About this community</h2>
            <p className="text-xs leading-relaxed text-muted">Ask for practical smartphone advice, share real-world experiences, and help others find the right phone.</p>
            <p className="mt-3 text-xs leading-relaxed text-muted">Be specific about your budget and how you use your phone. Helpful, respectful replies make better recommendations.</p>
          </section>
          <section className="rounded-xl border border-edge bg-surface p-4">
            <h2 className="mb-3 font-display text-sm font-semibold text-ink">Browse topics</h2>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.filter((category) => category !== 'All').map((category) => (
                <button key={category} type="button" onClick={() => setActiveCategory(category)} className="rounded-full border border-edge bg-bg px-2.5 py-1 text-[11px] text-muted transition-colors hover:border-primary hover:text-primary">
                  #{category}
                </button>
              ))}
            </div>
          </section>
          {isSupabaseConfigured && !loadError && (
            <p className="px-1 text-xs text-muted" aria-live="polite">{discussions.filter((discussion) => !discussion.isSample).length} member discussions</p>
          )}
        </aside>
      </div>

      {questionOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setQuestionOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="ask-question-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-edge bg-surface p-5 shadow-xl md:p-6" onClick={(event) => event.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2 id="ask-question-title" className="font-display text-lg font-bold text-ink">Ask the Community</h2>
                <p className="mt-1 text-xs text-muted">Give members enough detail to offer useful advice.</p>
              </div>
              <button type="button" onClick={() => setQuestionOpen(false)} aria-label="Close question form" className="rounded-md px-2 py-1 text-xl text-muted hover:text-ink">×</button>
            </div>
            <form onSubmit={(event) => void submitQuestion(event)} className="space-y-3">
              {actionError && <p className="text-sm text-danger" role="alert">{actionError}</p>}
              <div>
                <label htmlFor="question-category" className="mb-1 block text-xs font-medium text-ink">Category</label>
                <select id="question-category" value={question.category} onChange={(event) => setQuestion((current) => ({ ...current, category: event.target.value }))} className="w-full rounded-md border border-edge bg-bg px-3 py-2.5 text-sm outline-none focus:border-primary">
                  {CATEGORIES.filter((category) => category !== 'All').map((category) => <option key={category}>{category}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="question-phone" className="mb-1 block text-xs font-medium text-ink">Phone (optional)</label>
                <select id="question-phone" value={question.phoneName} onChange={(event) => setQuestion((current) => ({ ...current, phoneName: event.target.value }))} className="w-full rounded-md border border-edge bg-bg px-3 py-2.5 text-sm outline-none focus:border-primary">
                  <option value="">No specific phone</option>
                  {phones.map((phone) => <option key={phone.id} value={`${phone.brand} ${phone.name}`}>{phone.brand} {phone.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="question-title" className="mb-1 block text-xs font-medium text-ink">Question title</label>
                <input id="question-title" required minLength={10} maxLength={140} value={question.title} onChange={(event) => setQuestion((current) => ({ ...current, title: event.target.value }))} placeholder="What would you like help with?" className="w-full rounded-md border border-edge bg-bg px-3 py-2.5 text-sm outline-none focus:border-primary" />
                <p className="mt-1 text-[11px] text-muted">10–140 characters</p>
              </div>
              <div>
                <label htmlFor="question-description" className="mb-1 block text-xs font-medium text-ink">Description</label>
                <textarea id="question-description" required minLength={20} maxLength={4000} rows={5} value={question.content} onChange={(event) => setQuestion((current) => ({ ...current, content: event.target.value }))} placeholder="Add your budget, priorities, and phones you are considering..." className="w-full resize-y rounded-md border border-edge bg-bg px-3 py-2.5 text-sm outline-none focus:border-primary" />
                <p className="mt-1 text-[11px] text-muted">20–4,000 characters</p>
              </div>
              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button type="button" onClick={() => setQuestionOpen(false)} className="flex-1 rounded-lg border border-edge py-2.5 text-sm text-muted transition-colors hover:border-primary hover:text-primary">Cancel</button>
                <button type="submit" disabled={savingQuestion} className="flex-1 rounded-lg bg-primary py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark disabled:opacity-50">
                  {savingQuestion ? 'Posting…' : 'Post Question'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
