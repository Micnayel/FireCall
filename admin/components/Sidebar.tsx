'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
const NAV = [['Dashboard', '/dashboard'], ['Fire Stations', '/fire-stations'], ['Incidents', '/incidents'], ['Dispatch', '/dispatch'], ['Users', '/users'], ['Locations', '/locations'], ['Reports', '/reports']];
export default function Sidebar() {
  const path = usePathname(); const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [path]);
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
    <>
      <button onClick={() => setOpen(true)} aria-label="Open navigation menu"
        className="md:hidden fixed top-3 left-3 z-40 rounded-lg bg-gray-800 text-white px-3 py-2 text-sm font-bold shadow">
        ☰ Menu{unread > 0 ? ` (${unread})` : ''}
      </button>
      {open && <button aria-hidden onClick={() => setOpen(false)} className="md:hidden fixed inset-0 bg-black/50 z-40" />}
      <aside className={`w-56 shrink-0 bg-gray-800 text-white min-h-screen p-4 flex flex-col gap-1 fixed inset-y-0 left-0 z-50 transition-transform md:static md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center justify-between mb-4">
          <span className="text-xl font-black">Fire<span className="text-red-500">Call</span></span>
          <button onClick={() => setOpen(false)} aria-label="Close navigation menu" className="md:hidden text-gray-300 hover:text-white text-lg px-2">✕</button>
        </div>
        {NAV.map(([label, href]) => (
          <Link key={href} href={href} className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${path.startsWith(href) ? 'bg-red-600' : 'hover:bg-gray-700'}`}>{label}</Link>))}
        <Link href="/notifications" className={`rounded-lg px-3 py-2.5 text-sm font-semibold flex items-center justify-between ${path.startsWith('/notifications') ? 'bg-red-600' : 'hover:bg-gray-700'}`}>
          <span>Alerts</span>
          {unread > 0 && <span className="rounded-full bg-red-500 text-white text-[11px] font-black px-2 py-0.5">{unread}</span>}
        </Link>
        <button onClick={out} className="mt-auto text-left text-sm text-gray-300 px-3 py-2.5 hover:text-white">Sign out</button>
      </aside>
    </>
  );
}
