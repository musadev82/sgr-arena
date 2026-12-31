// Supabase Edge Function: admin-manage-user
// Securely removes (deactivates + Auth-bans) or reactivates (Auth-unbans)
// a Personal or Business account on behalf of an authenticated Super Admin.
// Never expose SUPABASE_SERVICE_ROLE_KEY in frontend code.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Edge Function environment secrets are missing.' }, 500);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Missing Authorization header.' }, 401);
  }

  const token = authHeader.slice('Bearer '.length);
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: callerData, error: callerError } = await adminClient.auth.getUser(token);
  if (callerError || !callerData.user) {
    return jsonResponse({ error: 'Invalid or expired session token.' }, 401);
  }

  const caller = callerData.user;
  if (caller.app_metadata?.role !== 'super_admin') {
    return jsonResponse({ error: 'Forbidden: Super Admin privileges required.' }, 403);
  }

  let payload: { action?: string; targetUserId?: string; reason?: string | null };
  try {
    payload = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const action = payload.action;
  const targetUserId = payload.targetUserId?.trim();
  const reason = typeof payload.reason === 'string' ? payload.reason.trim() : null;

  if (!targetUserId || (action !== 'remove' && action !== 'reactivate')) {
    return jsonResponse({ error: 'Valid action ("remove" | "reactivate") and targetUserId are required.' }, 400);
  }

  if (action === 'remove' && targetUserId === caller.id) {
    return jsonResponse({ error: 'You cannot remove your own Super Admin account.' }, 400);
  }

  const { data: targetData, error: targetLookupError } = await adminClient.auth.admin.getUserById(targetUserId);
  if (targetLookupError || !targetData.user) {
    return jsonResponse({ error: 'Target auth user not found.' }, 404);
  }
  if (targetData.user.app_metadata?.role === 'super_admin') {
    return jsonResponse({ error: 'Super Admin accounts cannot be removed or modified here.' }, 403);
  }

  if (action === 'remove') {
    // 1. Archive registration, revoke active partner privileges & record audit event atomically.
    const { data: registration, error: rpcError } = await callerClient.rpc('admin_remove_user', {
      target_user_id: targetUserId,
      removal_reason_input: reason,
    });
    if (rpcError) {
      return jsonResponse({ error: rpcError.message }, 400);
    }

    // 2. Ban user in Supabase Auth (100 years) to prevent any future login or token refresh.
    const { error: banError } = await adminClient.auth.admin.updateUserById(targetUserId, {
      ban_duration: '876000h',
    });
    if (banError) {
      return jsonResponse({
        error: `Account archived in database, but Supabase Auth ban failed: ${banError.message}`,
      }, 500);
    }

    // 3. Best-effort global sign-out of existing active sessions.
    await adminClient.auth.admin.signOut(targetUserId, 'global').catch(() => undefined);

    return jsonResponse({ registration, authBanned: true });
  }

  // Reactivate flow:
  // 1. Unban user in Supabase Auth.
  const { error: unbanError } = await adminClient.auth.admin.updateUserById(targetUserId, {
    ban_duration: 'none',
  });
  if (unbanError) {
    return jsonResponse({ error: `Failed to restore Auth login access: ${unbanError.message}` }, 500);
  }

  // 2. Restore registration status safely (without restoring revoked partner badges).
  const { data: registration, error: rpcError } = await callerClient.rpc('admin_reactivate_user', {
    target_user_id: targetUserId,
  });
  if (rpcError) {
    return jsonResponse({ error: rpcError.message }, 400);
  }

  return jsonResponse({ registration, authBanned: false });
});
