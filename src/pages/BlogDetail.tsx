import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import BlogComments from '../components/blogs/BlogComments';
import { formatBlogDate, type Blog } from '../data/blogs';
import { phones } from '../data/phones';
import { useAuth } from '../context/AuthContext';
import { createBlogComment, deleteBlogPost, fetchBlogById } from '../lib/blogsService';

export default function BlogDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [blog, setBlog] = useState<Blog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showSimplificationPlaceholder, setShowSimplificationPlaceholder] = useState(false);
  const [showCommentAnalysisPlaceholder, setShowCommentAnalysisPlaceholder] = useState(false);

  const isOwner = blog?.authorId === user?.id;
  const currentUserName = user?.user_metadata?.full_name || user?.email || 'SGR Arena User';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setShowSimplificationPlaceholder(false);
    setShowCommentAnalysisPlaceholder(false);

    fetchBlogById(id ?? '', user)
      .then((nextBlog) => {
        if (active) setBlog(nextBlog);
      })
      .catch((loadError: Error) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, user]);

  const handleAddComment = async (text: string) => {
    if (!blog || !user) return;
    const newComment = await createBlogComment(blog.id, user.id, text, user);
    setBlog((current) => current ? { ...current, comments: [newComment, ...current.comments] } : current);
  };

  const handleDelete = async () => {
    if (!blog || !window.confirm('Are you sure you want to delete this blog?')) {
      return;
    }

    try {
      setError('');
      await deleteBlogPost(blog.id);
      navigate('/blogs');
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete this blog.');
    }
  };

  if (loading) {
    return <div className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-muted">Loading blog...</div>;
  }

  if (error) {
    return <div className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-danger">{error}</div>;
  }

  if (!blog) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center">
        <h1 className="font-display text-3xl font-bold text-ink">Blog not found</h1>
        <Link to="/blogs" className="mt-4 inline-block text-primary hover:underline">
          Return to blogs
        </Link>
      </div>
    );
  }

  const relatedPhone = blog.relatedSmartphoneId ? phones.find((phone) => phone.id === blog.relatedSmartphoneId) : null;
  const blogComments = blog.comments.filter((comment) => comment.blogId === blog.id);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 md:py-10">
      <div className="mb-6 flex flex-wrap items-center gap-2 text-sm text-muted">
        <Link to="/" className="hover:text-primary">Home</Link>
        <span>/</span>
        <Link to="/blogs" className="hover:text-primary">Blogs</Link>
        <span>/</span>
        <span className="text-ink">{blog.title}</span>
      </div>

      <article className="mx-auto max-w-4xl">
        <div className="mb-4 inline-flex rounded-full bg-primary/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
          {blog.category}
        </div>

        <h1 className="font-display text-3xl font-bold leading-tight text-ink md:text-5xl">{blog.title}</h1>

        <div className="mt-5 flex flex-wrap items-center gap-3 text-sm text-muted">
          <span>{blog.authorName}</span>
          <span>•</span>
          <span>{formatBlogDate(blog.createdAt)}</span>
          <span>•</span>
          <span>{blog.readingTime}</span>
        </div>

        {blog.coverImage ? (
          <img src={blog.coverImage} alt={blog.title} className="mt-7 h-[260px] w-full rounded-2xl object-cover md:h-[420px]" />
        ) : (
          <div className="mt-7 flex h-[220px] items-center justify-center rounded-2xl border border-dashed border-edge bg-bg text-sm text-muted md:h-[320px]">
            No cover image added yet
          </div>
        )}

        {relatedPhone && (
          <div className="mt-6 rounded-xl border border-edge bg-bg px-4 py-3 text-sm text-muted">
            Related smartphone: <span className="font-semibold text-ink">{relatedPhone.brand} {relatedPhone.name}</span>
          </div>
        )}

        <div className="mt-8 space-y-6 text-base leading-8 text-muted md:text-lg">
          <p>{blog.description}</p>
        </div>

        <div className="mt-5">
          <button
            type="button"
            onClick={() => setShowSimplificationPlaceholder(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark"
          >
            <span aria-hidden="true">✨</span>
            Simplify Blog with AI
          </button>

          {showSimplificationPlaceholder && (
            <section className="mt-4 rounded-xl border border-primary/20 bg-primary-light/50 p-4" aria-labelledby="blog-ai-simplification-title" aria-live="polite">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 id="blog-ai-simplification-title" className="font-display font-bold text-ink">AI Simplified Explanation</h2>
                    <span className="rounded-full border border-primary/20 bg-primary-light px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">AI · Coming soon</span>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-muted">
                    AI processing is not connected yet. No simplified explanation has been generated. This article’s original content remains unchanged.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSimplificationPlaceholder(false)}
                  className="self-start rounded-md px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-surface hover:text-ink"
                  aria-label="Hide AI simplified explanation placeholder"
                >
                  Hide
                </button>
              </div>
            </section>
          )}
        </div>

        {blog.images.length > 1 && (
          <div className="mt-10 grid gap-4 md:grid-cols-2">
            {blog.images.slice(1).map((image, index) => (
              <img
                key={image.id}
                src={image.url}
                alt={image.altText || `${blog.title} gallery ${index + 1}`}
                className="h-64 w-full rounded-2xl object-cover"
              />
            ))}
          </div>
        )}

        {blog.tags.length > 0 && (
          <div className="mt-10">
            <h3 className="font-display text-xl font-bold text-ink">Tags</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {blog.tags.map((tag) => (
                <span key={tag} className="rounded-full border border-edge bg-bg px-3 py-1.5 text-xs font-medium text-muted">
                  #{tag}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="mt-10 rounded-2xl border border-edge bg-surface p-5 md:p-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-xl font-bold text-ink">Comments on this blog</h2>
              <p className="mt-1 text-sm text-muted">
                {blogComments.length} comment{blogComments.length === 1 ? '' : 's'} for this post
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCommentAnalysisPlaceholder(true)}
              className="inline-flex w-fit items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-primary-dark"
            >
              <span aria-hidden="true">✨</span>
              Analyze Comments with AI
            </button>
          </div>

          {showCommentAnalysisPlaceholder && (
            <section className="mt-4 rounded-xl border border-edge bg-bg p-4" aria-labelledby="blog-ai-comments-title" aria-live="polite">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 id="blog-ai-comments-title" className="font-display font-bold text-ink">AI Comment Analysis</h3>
                    {blogComments.length > 0 && (
                      <span className="rounded-full border border-primary/20 bg-primary-light px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">AI · Coming soon</span>
                    )}
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-muted">
                    {blogComments.length === 0
                      ? 'No comments or reviews available yet. Be the first to share your thoughts!'
                      : `AI comment analysis will be available in a future phase. ${blogComments.length} genuine comment${blogComments.length === 1 ? '' : 's'} for this blog post are available, but no analysis has been generated.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCommentAnalysisPlaceholder(false)}
                  className="self-start rounded-md px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-surface hover:text-ink"
                  aria-label="Hide AI comment analysis placeholder"
                >
                  Hide
                </button>
              </div>
            </section>
          )}
        </div>

        <BlogComments
          comments={blogComments}
          onAddComment={handleAddComment}
          currentUserName={currentUserName}
          isAuthenticated={Boolean(user)}
        />

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <Link to="/blogs" className="text-sm font-medium text-primary hover:underline">← Back to all blogs</Link>

          {isOwner && (
            <div className="flex items-center gap-2">
              <Link to={`/blogs/${blog.id}/edit`} className="rounded-lg border border-edge bg-bg px-3.5 py-2 text-sm font-medium text-ink hover:border-primary hover:text-primary">
                Edit Blog
              </Link>
              <button
                type="button"
                onClick={handleDelete}
                className="rounded-lg border border-danger/20 bg-danger/5 px-3.5 py-2 text-sm font-medium text-danger hover:bg-danger hover:text-white"
              >
                Delete Blog
              </button>
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
