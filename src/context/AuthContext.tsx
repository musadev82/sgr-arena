import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { getRegistrationStatus, type RegistrationStatus } from '../lib/registrations';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
  passwordRecovery: boolean;
  registrationStatus: RegistrationStatus | null;
  registrationLoading: boolean;
  registrationError: string;
  refreshRegistrationStatus: () => Promise<void>;
  signOut: () => Promise<{ error: Error | null }>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [registrationStatus, setRegistrationStatus] = useState<RegistrationStatus | null>(null);
  const [registrationLoading, setRegistrationLoading] = useState(false);
  const [registrationError, setRegistrationError] = useState('');
  const [checkedUserId, setCheckedUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setSession(data.session);
        setLoading(false);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT') {
        setPasswordRecovery(false);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const userId = session?.user.id;
    if (!userId) {
      setRegistrationStatus(null);
      setRegistrationError('');
      setCheckedUserId(null);
      setRegistrationLoading(false);
      return;
    }

    let active = true;
    setRegistrationLoading(true);
    setRegistrationError('');
    getRegistrationStatus(userId)
      .then(status => {
        if (active) {
          setRegistrationStatus(status);
          setCheckedUserId(userId);
        }
      })
      .catch(error => {
        if (active) {
          setRegistrationError(error instanceof Error ? error.message : 'Unable to verify your account status.');
          setCheckedUserId(userId);
        }
      })
      .finally(() => {
        if (active) setRegistrationLoading(false);
      });

    return () => {
      active = false;
    };
  }, [session?.user.id]);

  async function signOut() {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }

    const { error } = await supabase.auth.signOut();
    return { error };
  }

  async function refreshRegistrationStatus() {
    if (!session?.user.id) return;
    setRegistrationLoading(true);
    setRegistrationError('');
    try {
      const status = await getRegistrationStatus(session.user.id);
      setRegistrationStatus(status);
      setCheckedUserId(session.user.id);
    } catch (error) {
      setRegistrationError(error instanceof Error ? error.message : 'Unable to verify your account status.');
    } finally {
      setRegistrationLoading(false);
    }
  }

  return (
    <AuthContext.Provider value={{
      session,
      user: session?.user ?? null,
      loading,
      passwordRecovery,
      registrationStatus,
      registrationLoading: registrationLoading || (!!session && checkedUserId !== session.user.id),
      registrationError,
      refreshRegistrationStatus,
      signOut,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }

  return context;
}
