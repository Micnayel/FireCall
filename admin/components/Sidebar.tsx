'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
const NAV = [['Dashboard', '/dashboard'], ['Fire Stations', '/fire-stations'], ['Incidents', '/incidents'], ['Dispatch', '/dispatch'], ['Users', '/users'], ['Locations', '/locations'], ['Reports', '/reports']];
export default function Sidebar() {
  const path = usePathname(); const router = useRouter();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { count } = await createClient().from('notifications').select('id', { count: 'exact', head: true }).eq('is_read', false);
      if (alive) setUnread(count ?? 0);
    };
    load();
    const t = setInterval(load, 30000);
    return () => { alive = false; clearInterval(t); };
  }, [path]);
  const out = async () => { await createClient().auth.signOut(); router.replace('/login'); };
  return (
    <aside className="w-56 shrink-0 bg-gray-800 text-white min-h-screen p-4 flex flex-col gap-1">
      <div className="text-xl font-black mb-4">Fire<span className="text-red-500">Call</span></div>
      {NAV.map(([label, href]) => (
        <Link key={href} href={href} className={`rounded-lg px-3 py-2 text-sm font-semibold ${path.startsWith(href) ? 'bg-red-600' : 'hover:bg-gray-700'}`}>{label}</Link>))}
      <Link href="/notifications" className={`rounded-lg px-3 py-2 text-sm font-semibold flex items-center justify-between ${path.startsWith('/notifications') ? 'bg-red-600' : 'hover:bg-gray-700'}`}>
        <span>Alerts</span>
        {unread > 0 && <span className="rounded-full bg-red-500 text-white text-[11px] font-black px-2 py-0.5">{unread}</span>}
      </Link>
      <button onClick={out} className="mt-auto text-left text-sm text-gray-300 px-3 py-2">Sign out</button>
    </aside>);
}
