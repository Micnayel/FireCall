'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '../../services/supabase';
export default function Login() {
  const router = useRouter(); const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [err, setErr] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email, password: pw });
    if (error) return setErr(error.message);
    router.replace('/dashboard'); router.refresh(); // middleware bounces non-authorized roles back here
  };
  return (
    <main className="min-h-screen grid place-items-center bg-gray-100">
      <form onSubmit={submit} className="bg-white p-8 rounded-2xl shadow w-96 space-y-4">
        <h1 className="text-2xl font-black text-gray-800">Fire<span className="text-red-600">Call</span> Admin</h1>
        <input className="w-full border rounded-lg p-3" placeholder="Email" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
        <input className="w-full border rounded-lg p-3" placeholder="Password" type="password" value={pw} onChange={e => setPw(e.target.value)} required />
        {err && <p className="text-red-600 text-sm">{err}</p>}
        <button className="w-full bg-red-600 text-white font-bold rounded-lg p-3">Sign in</button>
        <p className="text-xs text-gray-500">Only verified dispatchers and administrators can access this site.</p>
        <p className="text-[11px] text-gray-400 text-center">BFP Region XII · FireCall Admin · Dispatch System</p>
      </form>
    </main>);
}
