'use client';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/services/supabase';
type S = { id: string; official_name: string; province: string; city: string; address: string; phone: string | null; lat: number | null; lng: number | null; is_active: boolean; is_verified: boolean };
export default function FireStations() {
  const sb = supabaseBrowser(); const [rows, setRows] = useState<S[]>([]); const [edit, setEdit] = useState<S | null>(null); const [msg, setMsg] = useState('');
  const load = async () => { const { data } = await sb.from('fire_stations_public').select('*').order('province').order('city'); setRows((data as S[]) ?? []); };
  useEffect(() => { load(); }, []);
  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (!edit) return; const f = new FormData(e.currentTarget); const errs: string[] = [];
    const run = async (p: PromiseLike<{ error: { message: string } | null }>) => { const { error } = await p; if (error) errs.push(error.message); };
    await run(sb.from('fire_stations').update({ official_name: f.get('name'), address: f.get('address'), is_active: f.get('active') === 'on', is_verified: f.get('verified') === 'on' }).eq('id', edit.id));
    if (f.get('phone')) await run(sb.rpc('set_station_hotline', { sid: edit.id, phone: f.get('phone') }));
    if (f.get('lat') && f.get('lng')) await run(sb.rpc('set_station_location', { sid: edit.id, lat: Number(f.get('lat')), lng: Number(f.get('lng')) }));
    setMsg(errs.length ? errs.join('; ') : 'Saved'); if (!errs.length) { setEdit(null); load(); }
  };
  return (
    <main className="p-6 space-y-4">
      <h1 className="text-2xl font-black text-gray-800">Fire Stations</h1>{msg && <p className="text-sm text-red-600">{msg}</p>}
      <table className="w-full bg-white rounded-xl text-sm"><thead className="text-left text-gray-500"><tr><th className="p-3">Station</th><th>Province</th><th>Hotline</th><th>GPS</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map(r => (<tr key={r.id} className="border-t hover:bg-gray-50"><td className="p-3 font-semibold">{r.official_name}</td><td>{r.province}</td><td>{r.phone ?? '—'}</td>
          <td>{r.lat != null ? `${r.lat.toFixed(4)}, ${r.lng!.toFixed(4)}` : '—'}</td><td>{r.is_verified ? 'Verified' : 'Unverified'}{r.is_active ? '' : ' · Inactive'}</td>
          <td><button className="text-red-600 font-bold" onClick={() => { setMsg(''); setEdit(r); }}>Edit</button></td></tr>))}</tbody></table>
      {edit && (
        <form onSubmit={save} className="bg-white p-6 rounded-2xl shadow max-w-xl space-y-3">
          <h2 className="font-bold">Edit {edit.official_name}</h2>
          <input name="name" defaultValue={edit.official_name} className="w-full border rounded p-2" required />
          <input name="address" defaultValue={edit.address === 'ADDRESS PENDING' ? '' : edit.address} placeholder="Complete address" className="w-full border rounded p-2" required />
          <input name="phone" defaultValue={edit.phone ?? ''} placeholder="Station hotline" className="w-full border rounded p-2" />
          <div className="flex gap-2"><input name="lat" defaultValue={edit.lat ?? ''} placeholder="Latitude" className="w-full border rounded p-2" /><input name="lng" defaultValue={edit.lng ?? ''} placeholder="Longitude" className="w-full border rounded p-2" /></div>
          <label className="block"><input type="checkbox" name="active" defaultChecked={edit.is_active} /> Operational</label>
          <label className="block"><input type="checkbox" name="verified" defaultChecked={edit.is_verified} /> Details verified against official BFP records</label>
          <div className="flex gap-2"><button className="bg-red-600 text-white font-bold rounded px-4 py-2">Save</button><button type="button" onClick={() => setEdit(null)} className="px-4 py-2">Cancel</button></div>
        </form>)}
    </main>);
}
