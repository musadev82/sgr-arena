import { getSupabaseClient } from './supabase';

export type PartnerRequestType = 'ads' | 'affiliate';
export type PartnerRequestStatus = 'pending' | 'approved' | 'rejected' | 'revoked';

export const PARTNER_PAYMENT_METHOD = 'EasyPaisa';
export const PARTNER_PAYMENT_ACCOUNT = '+92334-5729722';

export const PARTNER_REGISTRATION_FEES: Record<PartnerRequestType, number> = {
  ads: 500,
  affiliate: 1000,
};

export const PARTNER_REQUEST_LABELS: Record<PartnerRequestType, string> = {
  ads: 'Advertising Registration',
  affiliate: 'Affiliate Marketing Registration',
};

export const PARTNER_FEE_LABELS: Record<PartnerRequestType, string> = {
  ads: 'Advertising Registration Fee',
  affiliate: 'Affiliate Marketing Registration Fee',
};

export function formatPKR(amount: number): string {
  return `Rs. ${amount.toLocaleString('en-US')}`;
}

export function getPartnerFeeAmount(type: PartnerRequestType): number {
  return PARTNER_REGISTRATION_FEES[type];
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PROOF_SIZE_BYTES = 5 * 1024 * 1024;
const PARTNER_PROOFS_BUCKET = 'partner-proofs';

const PARTNER_REQUEST_COLUMNS =
  'id, user_id, request_type, business_name, contact_email, phone_number, business_website, business_information, payment_amount, payment_screenshot_path, status, submitted_at, reviewed_at, reviewed_by, admin_note';

export interface PartnerRequest {
  id: string;
  user_id: string;
  request_type: PartnerRequestType;
  business_name: string;
  contact_email: string;
  phone_number: string | null;
  business_website: string | null;
  business_information: string;
  payment_amount: number;
  payment_screenshot_path: string;
  status: PartnerRequestStatus;
  submitted_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  admin_note: string | null;
}

export interface SubmitPartnerRequestInput {
  userId: string;
  requestType: PartnerRequestType;
  businessName: string;
  contactEmail: string;
  phoneNumber: string;
  businessWebsite: string;
  businessInformation: string;
  proofFile: File;
}

interface SupabaseErrorLike {
  message?: unknown;
  code?: unknown;
  details?: unknown;
  hint?: unknown;
  statusCode?: unknown;
}

export function extractSupabaseError(error: unknown): {
  message: string;
  code: string;
  details: string;
  hint: string;
} {
  if (error instanceof Error) {
    const withMeta = error as Error & SupabaseErrorLike;
    return {
      message: error.message || '',
      code:
        typeof withMeta.code === 'string'
          ? withMeta.code
          : typeof withMeta.statusCode === 'string' || typeof withMeta.statusCode === 'number'
            ? String(withMeta.statusCode)
            : '',
      details: typeof withMeta.details === 'string' ? withMeta.details : '',
      hint: typeof withMeta.hint === 'string' ? withMeta.hint : '',
    };
  }
  if (typeof error === 'object' && error !== null) {
    const err = error as SupabaseErrorLike;
    return {
      message: typeof err.message === 'string' ? err.message : '',
      code:
        typeof err.code === 'string'
          ? err.code
          : typeof err.statusCode === 'string' || typeof err.statusCode === 'number'
            ? String(err.statusCode)
            : '',
      details: typeof err.details === 'string' ? err.details : '',
      hint: typeof err.hint === 'string' ? err.hint : '',
    };
  }
  if (typeof error === 'string') {
    return { message: error, code: '', details: '', hint: '' };
  }
  return { message: '', code: '', details: '', hint: '' };
}

function getReadableError(error: unknown, fallback: string): string {
  const { message, code, details, hint } = extractSupabaseError(error);
  const lower = `${code} ${message} ${details} ${hint}`.toLowerCase();

  if (
    lower.includes('partner_requests') &&
    (code === '42P01' || code === 'PGRST205' || lower.includes('does not exist') || lower.includes('schema cache'))
  ) {
    return 'Database table "partner_requests" was not found. Run supabase/migrations/20261231000000_create_partner_requests.sql in Supabase SQL Editor.';
  }
  if (
    lower.includes('payment_amount') &&
    (code === '42703' || code === 'PGRST204' || lower.includes('does not exist') || lower.includes('schema cache'))
  ) {
    return 'Database column "payment_amount" is missing. Run supabase/migrations/20261231010000_add_partner_request_fees.sql in Supabase SQL Editor.';
  }
  if (lower.includes('bucket not found') || (lower.includes('partner-proofs') && lower.includes('not found'))) {
    return 'Storage bucket "partner-proofs" was not found. Run supabase/migrations/20261231000000_create_partner_requests.sql in Supabase SQL Editor.';
  }
  if (code === '23505' || lower.includes('partner_requests_active_unique_idx') || lower.includes('duplicate key')) {
    return 'You already have a pending or approved request for this program.';
  }
  if (code === '42501' || lower.includes('row-level security policy') || lower.includes('permission denied')) {
    const suffix = code ? ` (${code})` : '';
    return `${message || 'Permission denied by database security policy.'}${suffix}${hint ? ` — ${hint}` : ''}`;
  }

  if (message) {
    const parts = [message];
    if (code) parts.push(`(code: ${code})`);
    if (hint) parts.push(`— ${hint}`);
    else if (details) parts.push(`— ${details}`);
    return parts.join(' ');
  }

  return fallback;
}

export function validatePartnerProofFile(file: File | null): string | null {
  if (!file) return 'Upload your payment transaction screenshot.';
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return 'Upload a JPG, PNG, or WebP image.';
  }
  if (file.size > MAX_PROOF_SIZE_BYTES) {
    return 'The screenshot must be 5 MB or smaller.';
  }
  return null;
}

export async function getMyPartnerRequests(userId: string): Promise<PartnerRequest[]> {
  const { data, error } = await getSupabaseClient()
    .from('partner_requests')
    .select(PARTNER_REQUEST_COLUMNS)
    .eq('user_id', userId)
    .order('submitted_at', { ascending: false });

  if (error) {
    console.error('[partnerRequests] Failed to load user partner requests:', error);
    throw new Error(getReadableError(error, 'Unable to load your partner requests.'));
  }

  return (data ?? []) as PartnerRequest[];
}

export async function submitPartnerRequest(input: SubmitPartnerRequestInput): Promise<PartnerRequest> {
  const fileError = validatePartnerProofFile(input.proofFile);
  if (fileError) {
    throw new Error(fileError);
  }

  const client = getSupabaseClient();
  const extension =
    input.proofFile.type === 'image/png'
      ? 'png'
      : input.proofFile.type === 'image/webp'
        ? 'webp'
        : 'jpg';
  const path = `${input.userId}/${crypto.randomUUID()}.${extension}`;

  const { error: uploadError } = await client.storage
    .from(PARTNER_PROOFS_BUCKET)
    .upload(path, input.proofFile, { contentType: input.proofFile.type, upsert: false });

  if (uploadError) {
    console.error('[partnerRequests] Screenshot upload failed:', uploadError);
    throw new Error(`Screenshot upload failed: ${getReadableError(uploadError, 'Unable to upload payment screenshot.')}`);
  }

  const { data, error: insertError } = await client
    .from('partner_requests')
    .insert({
      user_id: input.userId,
      request_type: input.requestType,
      business_name: input.businessName.trim(),
      contact_email: input.contactEmail.trim(),
      phone_number: input.phoneNumber.trim() || null,
      business_website: input.businessWebsite.trim() || null,
      business_information: input.businessInformation.trim(),
      payment_screenshot_path: path,
      status: 'pending',
    })
    .select(PARTNER_REQUEST_COLUMNS)
    .single();

  if (insertError || !data) {
    console.error('[partnerRequests] Database insert failed:', insertError);
    const { error: cleanupError } = await client.storage.from(PARTNER_PROOFS_BUCKET).remove([path]);
    if (cleanupError) {
      console.error('[partnerRequests] Failed to clean up uploaded screenshot after insert error:', cleanupError);
    }
    const reason = getReadableError(insertError, 'Database did not return the saved request.');
    throw new Error(`Request submission failed: ${reason}`);
  }

  return data as PartnerRequest;
}

export async function getAdminPartnerRequests(): Promise<PartnerRequest[]> {
  const { data, error } = await getSupabaseClient()
    .from('partner_requests')
    .select(PARTNER_REQUEST_COLUMNS)
    .order('submitted_at', { ascending: false });

  if (error) {
    console.error('[partnerRequests] Failed to load admin partner requests:', error);
    throw new Error(getReadableError(error, 'Unable to load partner requests.'));
  }

  return (data ?? []) as PartnerRequest[];
}

export async function getAdminPartnerRequestsByType(
  requestType: PartnerRequestType,
): Promise<PartnerRequest[]> {
  const { data, error } = await getSupabaseClient()
    .from('partner_requests')
    .select(PARTNER_REQUEST_COLUMNS)
    .eq('request_type', requestType)
    .order('submitted_at', { ascending: false });

  if (error) {
    console.error(`[partnerRequests] Failed to load ${requestType} requests:`, error);
    throw new Error(
      getReadableError(
        error,
        requestType === 'ads'
          ? 'Unable to load Requests for Ads.'
          : 'Unable to load Requests for Affiliate Marketing.',
      ),
    );
  }

  return (data ?? []) as PartnerRequest[];
}

export async function getPartnerProofUrl(path: string): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .storage.from(PARTNER_PROOFS_BUCKET)
    .createSignedUrl(path, 300);

  if (error) {
    console.error('[partnerRequests] Failed to create signed proof URL:', error);
    throw new Error(getReadableError(error, 'Unable to open the payment screenshot.'));
  }

  return data.signedUrl;
}

export async function reviewPartnerRequest(
  requestId: string,
  reviewerId: string,
  status: 'approved' | 'rejected',
): Promise<void> {
  const { data, error } = await getSupabaseClient()
    .from('partner_requests')
    .update({
      status,
      reviewed_at: new Date().toISOString(),
      reviewed_by: reviewerId,
    })
    .eq('id', requestId)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle();

  if (error) {
    console.error('[partnerRequests] Failed to review partner request:', error);
    throw new Error(getReadableError(error, 'Unable to update this request.'));
  }
  if (!data) {
    throw new Error('This request was already reviewed. Refresh the list and try again.');
  }
}

export function getLatestPartnerRequest(
  requests: PartnerRequest[],
  type: PartnerRequestType,
): PartnerRequest | null {
  return requests.find(item => item.request_type === type) ?? null;
}
