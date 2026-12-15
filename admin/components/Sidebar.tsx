'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
const NAV = [['Dashboard', '/dashboard'], ['Fire Stations', '/fire-stations'], ['Incidents', '/incidents'], ['Dispatch', '/dispatch'], ['Users', '/users'], ['Locations', '/locations'], ['Reports', '/reports']];
export default function Sidebar() {
  const path = usePathname(); const router = useRouter();
  const out = async () => { await createClient().auth.signOut(); router.replace('/login'); };
  return (
    <aside className="w-56 shrink-0 bg-gray-800 text-white min-h-screen p-4 flex flex-col gap-1">
      <div className="text-xl font-black mb-4">Fire<span className="text-red-500">Call</span></div>
      {NAV.map(([label, href]) => (
        <Link key={href} href={href} className={`rounded-lg px-3 py-2 text-sm font-semibold ${path.startsWith(href) ? 'bg-red-600' : 'hover:bg-gray-700'}`}>{label}</Link>))}
      <button onClick={out} className="mt-auto text-left text-sm text-gray-300 px-3 py-2">Sign out</button>
    </aside>);
}
