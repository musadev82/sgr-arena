import { getSupabaseClient } from './supabase';

export type RegistrationStatus = 'pending' | 'approved' | 'rejected' | 'removed';
export type RegistrationType = 'personal' | 'business';

export interface UserRegistration {
  user_id: string;
  full_name: string | null;
  email: string;
  registration_type: RegistrationType;
  business_name: string | null;
  business_information: string | null;
  email_verified_at: string | null;
  payment_screenshot_path: string | null;
  status: RegistrationStatus;
  submitted_at: string;
  reviewed_at: string | null;
  admin_note: string | null;
  previous_status?: 'pending' | 'approved' | 'rejected' | null;
  removed_at?: string | null;
  removed_by?: string | null;
  removed_by_email?: string | null;
  removal_reason?: string | null;
  reactivated_at?: string | null;
  reactivated_by?: string | null;
}

export interface UserHistoryEvent {
  id: string;
  user_id: string;
  action: 'removed' | 'reactivated';
  user_name: string | null;
  user_email: string;
  registration_type: RegistrationType;
  previous_status: string | null;
  new_status: string;
  performed_by: string | null;
  performed_by_email: string | null;
  reason: string | null;
  performed_at: string;
}

export interface AdminUserActionResult {
  registration: UserRegistration;
  authBanSynced: boolean;
  warning?: string;
}

const BASE_REGISTRATION_COLUMNS =
  'user_id, full_name, email, registration_type, business_name, business_information, email_verified_at, payment_screenshot_path, status, submitted_at, reviewed_at, admin_note';

const FULL_REGISTRATION_COLUMNS =
  `${BASE_REGISTRATION_COLUMNS}, previous_status, removed_at, removed_by, removed_by_email, removal_reason, reactivated_at, reactivated_by`;

export async function getUserRegistration(userId: string): Promise<UserRegistration | null> {
  const { data, error } = await getSupabaseClient()
    .from('user_registrations')
    .select('user_id, full_name, email, registration_type, business_name, business_information, email_verified_at, payment_screenshot_path, status, submitted_at, reviewed_at, admin_note')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return (data as UserRegistration | null) ?? null;
}

export async function getRegistrationStatus(userId: string): Promise<RegistrationStatus | null> {
  const { data, error } = await getSupabaseClient()
    .from('user_registrations')
    .select('status')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return (data?.status as RegistrationStatus | undefined) ?? null;
}

export async function uploadRegistrationProof(userId: string, file: File) {
  const client = getSupabaseClient();
  const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${userId}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await client.storage
    .from('registration-proofs')
    .upload(path, file, { contentType: file.type, upsert: false });

  if (uploadError) throw uploadError;

  const { data, error: updateError } = await client
    .from('user_registrations')
    .update({ payment_screenshot_path: path })
    .eq('user_id', userId)
    .eq('registration_type', 'business')
    .eq('status', 'pending')
    .select('user_id')
    .maybeSingle();

  if (updateError) throw updateError;
  if (!data) throw new Error('Your account is no longer waiting for payment proof.');
}

export async function getAdminRegistrations(): Promise<UserRegistration[]> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('user_registrations')
    .select(FULL_REGISTRATION_COLUMNS)
    .order('submitted_at', { ascending: false });

  if (error) {
    const message = String((error as { message?: unknown }).message ?? '').toLowerCase();
    if (message.includes('removed_at') || message.includes('previous_status') || message.includes('schema cache')) {
      const fallback = await client
        .from('user_registrations')
        .select(BASE_REGISTRATION_COLUMNS)
        .order('submitted_at', { ascending: false });
      if (fallback.error) throw fallback.error;
      return (fallback.data ?? []) as UserRegistration[];
    }
    throw error;
  }
  return (data ?? []) as UserRegistration[];
}

export async function getAdminUserHistoryEvents(): Promise<UserHistoryEvent[]> {
  const { data, error } = await getSupabaseClient()
    .from('user_history_events')
    .select('id, user_id, action, user_name, user_email, registration_type, previous_status, new_status, performed_by, performed_by_email, reason, performed_at')
    .order('performed_at', { ascending: false })
    .limit(200);

  if (error) {
    throw new Error(error.message || 'Unable to load user history events.');
  }

  return (data ?? []) as UserHistoryEvent[];
}

function getRpcErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  return fallback;
}

export async function removeUserAccount(
  targetUserId: string,
  reason: string,
): Promise<AdminUserActionResult> {
  const client = getSupabaseClient();
  const cleanedReason = reason.trim() || null;

  // Prefer the trusted server-side Edge Function (bans Supabase Auth login + archives DB atomically).
  const { data: fnData, error: fnError } = await client.functions.invoke('admin-manage-user', {
    body: { action: 'remove', targetUserId, reason: cleanedReason },
  });

  if (!fnError && fnData?.registration) {
    return {
      registration: fnData.registration as UserRegistration,
      authBanSynced: Boolean(fnData.authBanned),
    };
  }

  // Fallback to the Super Admin-only SECURITY DEFINER RPC when the Edge Function is not deployed locally.
  const fnMessage = fnError ? getRpcErrorMessage(fnError, '') : '';
  const { data: rpcData, error: rpcError } = await client.rpc('admin_remove_user', {
    target_user_id: targetUserId,
    removal_reason_input: cleanedReason,
  });

  if (rpcError || !rpcData) {
    const baseMsg = getRpcErrorMessage(rpcError, fnMessage || 'Unable to remove this user account.');
    throw new Error(baseMsg);
  }

  return {
    registration: rpcData as UserRegistration,
    authBanSynced: false,
    warning:
      'Account deactivated and archived in the database (app login & protected features blocked). Deploy the "admin-manage-user" Supabase Edge Function to also enforce Supabase Auth-level banning.',
  };
}

export async function reactivateUserAccount(targetUserId: string): Promise<AdminUserActionResult> {
  const client = getSupabaseClient();

  const { data: fnData, error: fnError } = await client.functions.invoke('admin-manage-user', {
    body: { action: 'reactivate', targetUserId },
  });

  if (!fnError && fnData?.registration) {
    return {
      registration: fnData.registration as UserRegistration,
      authBanSynced: true,
    };
  }

  const fnMessage = fnError ? getRpcErrorMessage(fnError, '') : '';
  const { data: rpcData, error: rpcError } = await client.rpc('admin_reactivate_user', {
    target_user_id: targetUserId,
  });

  if (rpcError || !rpcData) {
    const baseMsg = getRpcErrorMessage(rpcError, fnMessage || 'Unable to reactivate this user account.');
    throw new Error(baseMsg);
  }

  return {
    registration: rpcData as UserRegistration,
    authBanSynced: false,
    warning:
      'Account reactivated in the database (previous partner badges were not restored). If the user was Auth-banned via Edge Function, deploy/call "admin-manage-user" to also remove the Auth ban.',
  };
}

export async function getRegistrationProofUrl(path: string) {
  const { data, error } = await getSupabaseClient()
    .storage.from('registration-proofs')
    .createSignedUrl(path, 300);
  if (error) throw error;
  return data.signedUrl;
}

export async function reviewRegistration(userId: string, reviewerId: string, status: 'approved' | 'rejected') {
  const { data, error } = await getSupabaseClient()
    .from('user_registrations')
    .update({
      status,
      reviewed_at: new Date().toISOString(),
      reviewed_by: reviewerId,
    })
    .eq('user_id', userId)
    .eq('registration_type', 'business')
    .eq('status', 'pending')
    .select('user_id')
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error('This registration was already reviewed. Refresh the list and try again.');
}

export async function resendVerificationEmail(email: string) {
  const trimmedEmail = email.trim();
  if (!trimmedEmail) throw new Error('Enter your email address first.');
  const { error } = await getSupabaseClient().auth.resend({
    type: 'signup',
    email: trimmedEmail,
    options: {
      emailRedirectTo: `${window.location.origin}/account-status`,
    },
  });
  if (error) throw error;
}

export function getAuthErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : '';
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
  const normalized = `${code} ${message}`.toLowerCase();

  if (normalized.includes('user is banned') || normalized.includes('banned')) {
    return 'This account has been deactivated by an administrator. Contact SGR Arena support if you believe this is a mistake.';
  }
  if (normalized.includes('rate_limit') || normalized.includes('rate limit') || normalized.includes('over_email_send_rate_limit')) {
    return 'Too many verification emails were requested. Wait a few minutes and try again.';
  }
  if (normalized.includes('error sending confirmation email') || normalized.includes('smtp')) {
    return `Verification email could not be sent (${message || 'email service error'}). Please try again later or contact support.`;
  }
  if (normalized.includes('user_already_exists') || normalized.includes('already registered')) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (normalized.includes('email not confirmed')) {
    return 'Your email address is not verified yet. Check your inbox (and spam folder) or resend the verification email below.';
  }
  if (normalized.includes('otp_expired') || normalized.includes('invalid or has expired')) {
    return 'This verification link is invalid or has expired. Request a new verification email below.';
  }
  return message || fallback;
}

export function readAuthRedirectError(): string {
  const searchParams = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const error = searchParams.get('error') || hashParams.get('error');
  const errorCode = searchParams.get('error_code') || hashParams.get('error_code');
  const errorDescription = searchParams.get('error_description') || hashParams.get('error_description');

  if (!error && !errorCode && !errorDescription) return '';
  if (errorCode === 'otp_expired') {
    return 'This verification link is invalid or has expired. Request a new verification email below.';
  }
  const readable = (errorDescription || errorCode || error || '').replace(/\+/g, ' ');
  return `Verification failed: ${readable}`;
}
