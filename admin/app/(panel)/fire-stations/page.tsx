'use client';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/services/supabase';
import { AdminStation, rpc } from '@/services/admin';

const slugFor = (name: string) =>
  name.toLowerCase().replace(/city|fire|station/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'station';

type Created = { email: string; password: string; station_name: string };

export default function FireStations() {
  const sb = supabaseBrowser();
  const [rows, setRows] = useState<AdminStation[]>([]);
  const [edit, setEdit] = useState<AdminStation | null>(null);
  const [acctFor, setAcctFor] = useState<AdminStation | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    try {
      setRows(await rpc<AdminStation[]>('admin_stations'));
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  useEffect(() => { load(); }, []);

  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (!edit) return; const f = new FormData(e.currentTarget); const errs: string[] = [];
    const run = async (p: PromiseLike<{ error: { message: string } | null }>) => { const { error } = await p; if (error) errs.push(error.message); };
    await run(sb.from('fire_stations').update({ official_name: f.get('name'), address: f.get('address'), is_active: f.get('active') === 'on', is_verified: f.get('verified') === 'on' }).eq('id', edit.id));
    if (f.get('phone')) await run(sb.rpc('set_station_hotline', { sid: edit.id, phone: f.get('phone') }));
    if (f.get('lat') && f.get('lng')) await run(sb.rpc('set_station_location', { sid: edit.id, lat: Number(f.get('lat')), lng: Number(f.get('lng')) }));
    setMsg(errs.length ? errs.join('; ') : 'Saved'); if (!errs.length) { setEdit(null); load(); }
  };

  const createAccount = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (!acctFor) return;
    const f = new FormData(e.currentTarget);
    setBusy(true); setMsg(''); setCreated(null);
    try {
      const { data, error } = await sb.functions.invoke('create-station-account', {
        body: {
          station_id: acctFor.id,
          email: String(f.get('email') ?? ''),
          password: String(f.get('password') ?? ''),
        },
      });
      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);
      setCreated(data as Created);
      setAcctFor(null);
      await load();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copyCreated = async () => {
    if (!created) return;
    await navigator.clipboard.writeText(`${created.email} / ${created.password}`).catch(() => undefined);
    setCopied(true);
  };

  return (
    <main className="p-6 space-y-4">
      <div>
        <h1 className="text-2xl font-black text-gray-800">Fire Stations</h1>
        <p className="text-sm text-gray-500">Each station should have its own login so its crew only sees incidents in its area of responsibility (its city/municipality).</p>
      </div>
      {msg && <p className="text-sm text-red-600">{msg}</p>}

      {created && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 max-w-xl">
          <p className="font-black text-amber-800">Station account created for {created.station_name}</p>
          <p className="text-sm text-gray-700 mt-1">Give these to the station now — the password is shown only once:</p>
          <p className="font-mono text-sm mt-2 bg-white rounded-lg border border-amber-200 p-3 break-all">{created.email} / {created.password}</p>
          <div className="flex gap-2 mt-3">
            <button onClick={copyCreated} className="rounded-lg bg-gray-800 text-white px-3 py-1.5 text-xs font-bold">{copied ? 'Copied ✓' : 'Copy credentials'}</button>
            <button onClick={() => { setCreated(null); setCopied(false); }} className="rounded-lg bg-white border border-gray-300 px-3 py-1.5 text-xs font-bold text-gray-700">Done</button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto bg-white rounded-xl shadow-sm">
        <table className="w-full text-sm min-w-[760px]">
          <thead className="text-left text-gray-500"><tr><th className="p-3">Station</th><th>Province</th><th>Hotline</th><th>GPS</th><th>Status</th><th>Crew logins</th><th /></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id} className="border-t hover:bg-gray-50">
              <td className="p-3 font-semibold">{r.official_name}</td>
              <td>{r.province}</td><td>{r.phone ?? '—'}</td>
              <td>{r.lat != null ? `${r.lat.toFixed(4)}, ${r.lng!.toFixed(4)}` : '—'}</td>
              <td>{r.is_verified ? 'Verified' : 'Unverified'}{r.is_active ? '' : ' · Inactive'}</td>
              <td>{r.crew_accounts > 0 ? <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[11px] font-bold">{r.crew_accounts} account{r.crew_accounts === 1 ? '' : 's'}</span> : <span className="text-amber-600 font-bold text-xs">None yet</span>}</td>
              <td className="whitespace-nowrap">
                <button className="text-red-600 font-bold mr-3" onClick={() => { setMsg(''); setEdit(r); }}>Edit</button>
                <button className="text-gray-700 font-bold underline underline-offset-2" onClick={() => { setMsg(''); setAcctFor(r); }}>Create login</button>
              </td>
            </tr>))}</tbody>
        </table>
      </div>

      {acctFor && (
        <form onSubmit={createAccount} className="bg-white p-6 rounded-2xl shadow max-w-xl space-y-3">
          <h2 className="font-bold">Create station login — {acctFor.official_name}</h2>
          <p className="text-xs text-gray-500">The account is a verified firefighter login that belongs only to this station. It will see only this station&apos;s assignments, and dispatch can only send it incidents in {acctFor.city} (its area of responsibility).</p>
          <label className="block text-sm">Email
            <input name="email" defaultValue={`${slugFor(acctFor.official_name)}@station.firecall.local`} className="w-full border rounded p-2 mt-1" required />
          </label>
          <label className="block text-sm">Password <span className="text-gray-400">(blank = generate one)</span>
            <input name="password" type="text" placeholder="Leave blank to auto-generate" className="w-full border rounded p-2 mt-1" />
          </label>
          <div className="flex gap-2">
            <button disabled={busy} className="bg-red-600 text-white font-bold rounded px-4 py-2 disabled:opacity-50">{busy ? 'Creating…' : 'Create account'}</button>
            <button type="button" onClick={() => setAcctFor(null)} className="px-4 py-2">Cancel</button>
          </div>
        </form>
      )}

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
