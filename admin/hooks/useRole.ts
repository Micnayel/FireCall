'use client';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/services/supabase';

export type Me = { id: string; role_id: number; role: string; full_name: string | null };

const ROLE_NAMES: Record<number, string> = { 1: 'citizen', 2: 'firefighter', 3: 'dispatcher', 4: 'admin' };

/** Current staff profile. Admin pages use it to hide admin-only controls. */
export function useMe(): { me: Me | null; loading: boolean } {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const sb = supabaseBrowser();
        const { data: { user } } = await sb.auth.getUser();
        if (!user) return;
        const { data } = await sb.from('users').select('id,role_id,full_name').eq('id', user.id).single();
        if (alive && data) {
          const role_id = Number(data.role_id);
          setMe({ id: data.id, role_id, role: ROLE_NAMES[role_id] ?? 'citizen', full_name: data.full_name });
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);
  return { me, loading };
}
