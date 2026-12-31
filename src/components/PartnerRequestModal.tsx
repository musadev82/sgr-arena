import { useEffect, useRef, useState } from 'react';
import {
  extractSupabaseError,
  formatPKR,
  getPartnerFeeAmount,
  PARTNER_FEE_LABELS,
  PARTNER_PAYMENT_ACCOUNT,
  PARTNER_PAYMENT_METHOD,
  submitPartnerRequest,
  validatePartnerProofFile,
  type PartnerRequest,
  type PartnerRequestType,
} from '../lib/partnerRequests';

interface PartnerRequestModalProps {
  requestType: PartnerRequestType;
  userId: string;
  defaultBusinessName?: string | null;
  defaultEmail?: string | null;
  defaultBusinessInformation?: string | null;
  onClose: () => void;
  onSubmitted: (request: PartnerRequest) => void;
}

export default function PartnerRequestModal({
  requestType,
  userId,
  defaultBusinessName,
  defaultEmail,
  defaultBusinessInformation,
  onClose,
  onSubmitted,
}: PartnerRequestModalProps) {
  const isAds = requestType === 'ads';
  const feeAmount = getPartnerFeeAmount(requestType);
  const formattedFee = formatPKR(feeAmount);
  const feeLabel = PARTNER_FEE_LABELS[requestType];
  const [businessName, setBusinessName] = useState(defaultBusinessName ?? '');
  const [contactEmail, setContactEmail] = useState(defaultEmail ?? '');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [businessWebsite, setBusinessWebsite] = useState('');
  const [businessInformation, setBusinessInformation] = useState(defaultBusinessInformation ?? '');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, submitting]);

  useEffect(() => {
    if (!proofFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(proofFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [proofFile]);

  function validate() {
    const nextErrors: Record<string, string> = {};
    if (!businessName.trim()) {
      nextErrors.businessName = 'Business name is required.';
    }
    if (!contactEmail.trim()) {
      nextErrors.contactEmail = 'Contact email is required.';
    } else if (!/\S+@\S+\.\S+/.test(contactEmail.trim())) {
      nextErrors.contactEmail = 'Enter a valid email address.';
    }
    if (!phoneNumber.trim()) {
      nextErrors.phoneNumber = 'Phone or WhatsApp number is required.';
    }
    if (!businessInformation.trim()) {
      nextErrors.businessInformation = isAds
        ? 'Describe your business and advertising goals.'
        : 'Describe your business and affiliate marketing plans.';
    }
    const proofError = validatePartnerProofFile(proofFile);
    if (proofError) {
      nextErrors.proofFile = proofError;
    }
    return nextErrors;
  }

  async function handleCopyAccount() {
    try {
      await navigator.clipboard.writeText(PARTNER_PAYMENT_ACCOUNT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }
    if (!proofFile) return;

    setSubmitting(true);
    setErrors({});
    try {
      const created = await submitPartnerRequest({
        userId,
        requestType,
        businessName,
        contactEmail,
        phoneNumber,
        businessWebsite,
        businessInformation,
        proofFile,
      });
      onSubmitted(created);
    } catch (error) {
      console.error('[PartnerRequestModal] Submission failed:', error);
      const { message } = extractSupabaseError(error);
      setErrors({
        form: message || 'Unable to submit your request right now.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const title = isAds ? 'Register for ads' : 'Register for affiliate marketing';
  const subtitle = isAds
    ? 'Submit your business details and payment screenshot for Super Admin approval to become an Ads Partner.'
    : 'Submit your business details and payment screenshot for Super Admin approval to become an Affiliate Partner.';

  return (
    <div
      role="presentation"
      onClick={() => {
        if (!submitting) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="partner-request-modal-title"
        onClick={event => event.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-edge bg-surface shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-edge px-5 py-4">
          <div>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                isAds ? 'bg-primary-light text-primary' : 'bg-success-light text-success'
              }`}
            >
              {isAds ? 'Ads Partner Program' : 'Affiliate Marketing Program'}
            </span>
            <h2 id="partner-request-modal-title" className="mt-1.5 font-display text-lg font-bold text-ink">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-muted">{subtitle}</p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close registration form"
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-bg hover:text-ink disabled:opacity-50"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-4 space-y-4">
          {errors.form && (
            <div role="alert" className="rounded-lg border border-danger/20 bg-danger/5 p-3 text-xs text-danger">
              {errors.form}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="partner-business-name" className="mb-1 block text-xs font-medium text-ink">
                Business name <span className="text-danger">*</span>
              </label>
              <input
                id="partner-business-name"
                type="text"
                value={businessName}
                onChange={event => {
                  setBusinessName(event.target.value);
                  setErrors(current => ({ ...current, businessName: '' }));
                }}
                placeholder="Your company or brand"
                className={`w-full rounded-lg border bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none ${
                  errors.businessName ? 'border-danger' : 'border-edge'
                }`}
              />
              {errors.businessName && <p className="mt-1 text-[11px] text-danger">{errors.businessName}</p>}
            </div>

            <div>
              <label htmlFor="partner-contact-email" className="mb-1 block text-xs font-medium text-ink">
                Contact email <span className="text-danger">*</span>
              </label>
              <input
                id="partner-contact-email"
                type="email"
                value={contactEmail}
                onChange={event => {
                  setContactEmail(event.target.value);
                  setErrors(current => ({ ...current, contactEmail: '' }));
                }}
                placeholder="business@example.com"
                className={`w-full rounded-lg border bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none ${
                  errors.contactEmail ? 'border-danger' : 'border-edge'
                }`}
              />
              {errors.contactEmail && <p className="mt-1 text-[11px] text-danger">{errors.contactEmail}</p>}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="partner-phone" className="mb-1 block text-xs font-medium text-ink">
                Phone / WhatsApp number <span className="text-danger">*</span>
              </label>
              <input
                id="partner-phone"
                type="tel"
                value={phoneNumber}
                onChange={event => {
                  setPhoneNumber(event.target.value);
                  setErrors(current => ({ ...current, phoneNumber: '' }));
                }}
                placeholder="+92 300 1234567"
                className={`w-full rounded-lg border bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none ${
                  errors.phoneNumber ? 'border-danger' : 'border-edge'
                }`}
              />
              {errors.phoneNumber && <p className="mt-1 text-[11px] text-danger">{errors.phoneNumber}</p>}
            </div>

            <div>
              <label htmlFor="partner-website" className="mb-1 block text-xs font-medium text-ink">
                Website or social link <span className="text-muted">(optional)</span>
              </label>
              <input
                id="partner-website"
                type="url"
                value={businessWebsite}
                onChange={event => setBusinessWebsite(event.target.value)}
                placeholder="https://yourbusiness.com"
                className="w-full rounded-lg border border-edge bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="partner-business-info" className="mb-1 block text-xs font-medium text-ink">
              Business details <span className="text-danger">*</span>
            </label>
            <textarea
              id="partner-business-info"
              rows={3}
              value={businessInformation}
              onChange={event => {
                setBusinessInformation(event.target.value);
                setErrors(current => ({ ...current, businessInformation: '' }));
              }}
              placeholder={
                isAds
                  ? 'Tell us about your business, products, and the ads you want to run.'
                  : 'Tell us about your business, products, and affiliate marketing plan.'
              }
              className={`w-full resize-none rounded-lg border bg-bg px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none ${
                errors.businessInformation ? 'border-danger' : 'border-edge'
              }`}
            />
            {errors.businessInformation && (
              <p className="mt-1 text-[11px] text-danger">{errors.businessInformation}</p>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-primary/25 bg-primary-light shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/15 bg-primary/5 px-4 py-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-primary">Payment Summary</p>
                <p className="mt-0.5 font-display text-sm font-bold text-ink">
                  {feeLabel}: <span className="text-primary">{formattedFee}</span>
                </p>
              </div>
              <span className="inline-flex items-center rounded-full bg-surface px-2.5 py-1 text-xs font-bold text-primary ring-1 ring-inset ring-primary/20">
                {formattedFee}
              </span>
            </div>

            <div className="space-y-2.5 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                    {PARTNER_PAYMENT_METHOD} Account Number
                  </p>
                  <p className="mt-0.5 text-base font-bold tracking-wide text-ink">{PARTNER_PAYMENT_ACCOUNT}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyAccount()}
                  className="rounded-lg border border-primary/30 bg-surface px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary hover:text-white"
                >
                  {copied ? 'Copied!' : 'Copy number'}
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-muted">
                Please send exactly <strong className="font-semibold text-ink">{formattedFee}</strong> to the {PARTNER_PAYMENT_METHOD} account number above and upload a clear payment screenshot below for verification.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="partner-payment-screenshot" className="mb-1 block text-xs font-medium text-ink">
              Payment screenshot <span className="text-danger">*</span>
            </label>
            <input
              ref={fileInputRef}
              id="partner-payment-screenshot"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={event => {
                const file = event.target.files?.[0] ?? null;
                setProofFile(file);
                setErrors(current => ({ ...current, proofFile: file ? validatePartnerProofFile(file) ?? '' : '' }));
              }}
              className={`w-full rounded-lg border bg-bg px-3 py-2 text-xs text-ink file:mr-3 file:rounded-md file:border-0 file:bg-primary-light file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-primary ${
                errors.proofFile ? 'border-danger' : 'border-edge'
              }`}
            />
            <p className="mt-1 text-[11px] text-muted">
              JPG, PNG, or WebP (max 5 MB). Visible only to you and the Super Admin team.
            </p>
            {errors.proofFile && <p className="mt-1 text-[11px] text-danger">{errors.proofFile}</p>}
            {previewUrl && proofFile && (
              <div className="mt-2.5 flex items-center gap-3 rounded-lg border border-edge bg-bg p-2">
                <img
                  src={previewUrl}
                  alt="Selected payment screenshot preview"
                  className="h-14 w-14 rounded-md border border-edge object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-ink">{proofFile.name}</p>
                  <p className="text-[11px] text-muted">{(proofFile.size / 1024).toFixed(1)} KB</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProofFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="rounded px-2 py-1 text-xs font-medium text-muted hover:text-danger"
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-edge pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-edge px-4 py-2 text-xs font-semibold text-muted transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary-dark disabled:opacity-60"
            >
              {submitting && (
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
              )}
              {submitting ? 'Submitting…' : 'Submit for approval'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
