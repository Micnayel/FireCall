import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../services/supabase';

export type Profile = { id: string; role_id: number; full_name: string | null; is_verified: boolean; requested_role: string | null };
const ROLE = { 1: 'citizen', 2: 'firefighter', 3: 'dispatcher', 4: 'admin' } as const;
type Ctx = {
  session: Session | null; profile: Profile | null; loading: boolean;
  role: 'citizen' | 'firefighter' | 'dispatcher' | 'admin'; isStaff: boolean; isGuest: boolean;
  signIn: (email: string, pw: string) => Promise<string | null>;
  signUp: (email: string, pw: string, meta: { full_name: string; phone: string; requested_role?: string }) => Promise<string | null>;
  signOut: () => Promise<void>;
};
const AuthCtx = createContext<Ctx>(null as any);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async (s: Session | null) => {
    setSession(s);
    if (!s) return setProfile(null);
    const { data } = await supabase.from('users').select('id,role_id,full_name,is_verified,requested_role').eq('id', s.user.id).single();
    setProfile(data as Profile | null);
  };
  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session) await load(data.session);
      else { // Guests are real (anonymous) users so reports have an owner and can be rate-limited.
        const r = await supabase.auth.signInAnonymously();
        await load(r.data.session);
      }
      setLoading(false);
    })();
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { setTimeout(() => load(s), 0); });
    return () => sub.subscription.unsubscribe();
  }, []);

  const role = ROLE[(profile?.role_id ?? 1) as 1 | 2 | 3 | 4];
  const value: Ctx = {
    session, profile, loading, role,
    isStaff: !!profile?.is_verified && role !== 'citizen',
    isGuest: !!session?.user.is_anonymous,
    signIn: async (email, password) => { const { error } = await supabase.auth.signInWithPassword({ email, password }); return error?.message ?? null; },
    signUp: async (email, password, meta) => { const { error } = await supabase.auth.signUp({ email, password, options: { data: meta } }); return error?.message ?? null; },
    signOut: async () => { await supabase.auth.signOut(); },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
