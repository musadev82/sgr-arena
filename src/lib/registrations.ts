import { getSupabaseClient } from './supabase';

export type RegistrationStatus = 'pending' | 'approved' | 'rejected';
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
}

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
  const { data, error } = await getSupabaseClient()
    .from('user_registrations')
    .select('user_id, full_name, email, registration_type, business_name, business_information, email_verified_at, payment_screenshot_path, status, submitted_at, reviewed_at, admin_note')
    .order('submitted_at', { ascending: false });

  if (error) throw error;
  return (data ?? []) as UserRegistration[];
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
