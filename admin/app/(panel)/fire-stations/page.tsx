'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { supabaseBrowser } from '@/services/supabase';
import { AdminStation, rpc } from '@/services/admin';

const slugFor = (name: string) =>
  name.toLowerCase().replace(/city|fire|station/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'station';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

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
  const [province, setProvince] = useState('All');
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const mapDiv = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<Map<string, mapboxgl.Marker>>(new Map());
  const [mapReady, setMapReady] = useState(false);
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? '';

  const provinces = useMemo(() => ['All', ...Array.from(new Set(rows.map((r) => r.province)))], [rows]);
  const filtered = useMemo(
    () =>
      rows.filter(
        (r) =>
          (province === 'All' || r.province === province) &&
          `${r.official_name} ${r.city} ${r.province} ${r.address}`.toLowerCase().includes(q.trim().toLowerCase()),
      ),
    [rows, province, q],
  );
  const withCoords = useMemo(() => filtered.filter((r) => r.lat != null && r.lng != null), [filtered]);

  const load = async () => {
    try {
      setRows(await rpc<AdminStation[]>('admin_stations'));
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  useEffect(() => { load(); }, []);

  // --- Map lifecycle ---------------------------------------------------------
  useEffect(() => {
    if (!token || !mapDiv.current || mapRef.current) return;
    mapboxgl.accessToken = token;
    const map = new mapboxgl.Map({
      container: mapDiv.current,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: [124.85, 6.65],
      zoom: 7.4,
    });
    map.addControl(new mapboxgl.NavigationControl({ visualizePitch: false }), 'top-right');
    mapRef.current = map;
    map.on('load', () => setMapReady(true));
    return () => { map.remove(); mapRef.current = null; markersRef.current.clear(); };
  }, [token]);

  // Rebuild pins whenever the filtered set changes; frame them.
  const filterKey = withCoords.map((r) => r.id).join(',');
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (const m of markersRef.current.values()) m.remove();
    markersRef.current.clear();
    const bounds = new mapboxgl.LngLatBounds();
    for (const r of withCoords) {
      const el = document.createElement('div');
      el.className = 'firecall-pin';
      el.style.cssText =
        'width:26px;height:26px;border-radius:9999px;background:#D32F2F;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45);cursor:pointer';
      el.title = r.official_name;
      const popup = new mapboxgl.Popup({ offset: 18 }).setHTML(
        `<strong>${esc(r.official_name)}</strong><br>${esc(r.city)}, ${esc(r.province)}<br>Hotline: ${esc(r.phone ?? '—')}<br>` +
          (r.is_verified
            ? '<span style="color:#2E7D32;font-weight:700">Verified</span>'
            : '<span style="color:#B8860B;font-weight:700">Unverified · city-center location</span>'),
      );
      const marker = new mapboxgl.Marker({ element: el })
        .setLngLat([r.lng!, r.lat!])
        .setPopup(popup)
        .addTo(map);
      el.addEventListener('click', () => setSelectedId(r.id));
      markersRef.current.set(r.id, marker);
      bounds.extend([r.lng!, r.lat!]);
    }
    if (withCoords.length > 1) map.fitBounds(bounds, { padding: 48, maxZoom: 11, duration: 600 });
    else if (withCoords.length === 1) map.flyTo({ center: [withCoords[0].lng!, withCoords[0].lat!], zoom: 11, duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey, mapReady]);

  // Fly to the row the user picked.
  useEffect(() => {
    const map = mapRef.current;
    const sel = rows.find((r) => r.id === selectedId);
    if (map && mapReady && sel?.lat != null && sel?.lng != null) {
      map.flyTo({ center: [sel.lng!, sel.lat!], zoom: 13, duration: 700 });
    }
  }, [selectedId, rows, mapReady]);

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
        <p className="text-sm text-gray-500">All BFP stations across Region XII. Each station should have its own login so its crew only sees incidents in its area of responsibility (its city/municipality).</p>
      </div>
      {msg && <p className="text-sm text-red-600">{msg}</p>}

      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          <span className="block text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1">Filter by province</span>
          <select value={province} onChange={(e) => setProvince(e.target.value)} className="border border-gray-300 rounded-lg p-2 text-sm bg-white min-w-[220px]">
            {provinces.map((p) => <option key={p} value={p}>{p === 'All' ? 'All provinces (Region XII)' : p}</option>)}
          </select>
        </label>
        <label className="text-sm flex-1 min-w-[220px]">
          <span className="block text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1">Search</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Station name, city, address…" className="w-full border border-gray-300 rounded-lg p-2 text-sm bg-white" />
        </label>
        <span className="text-xs text-gray-500 pb-2">
          {filtered.length} station{filtered.length === 1 ? '' : 's'} · {withCoords.length} with map pins
        </span>
      </div>

      <div className="relative bg-white rounded-2xl shadow-sm overflow-hidden border border-gray-200">
        <div ref={mapDiv} className="h-[440px] w-full" />
        {!token && (
          <div className="absolute inset-0 grid place-items-center text-sm text-gray-500 bg-gray-50">
            Map token not configured (NEXT_PUBLIC_MAPBOX_TOKEN).
          </div>
        )}
        <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-gray-600 shadow">
          <span className="inline-block w-2.5 h-2.5 rounded-full bg-red-600" /> Fire station
          <span className="text-gray-400">· unverified pins are city-center locations</span>
        </div>
      </div>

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
          <tbody>{filtered.map(r => (
            <tr key={r.id} onClick={() => setSelectedId(r.id)} className={`border-t hover:bg-gray-50 cursor-pointer ${selectedId === r.id ? 'bg-red-50' : ''}`}>
              <td className="p-3 font-semibold">{r.official_name}</td>
              <td>{r.province}</td><td>{r.phone ?? '—'}</td>
              <td>{r.lat != null ? `${r.lat.toFixed(4)}, ${r.lng!.toFixed(4)}` : '—'}</td>
              <td>{r.is_verified ? 'Verified' : 'Unverified'}{r.is_active ? '' : ' · Inactive'}</td>
              <td>{r.crew_accounts > 0 ? <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[11px] font-bold">{r.crew_accounts} account{r.crew_accounts === 1 ? '' : 's'}</span> : <span className="text-amber-600 font-bold text-xs">None yet</span>}</td>
              <td className="whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                <button className="text-red-600 font-bold mr-3" onClick={() => { setMsg(''); setEdit(r); }}>Edit</button>
                <button className="text-gray-700 font-bold underline underline-offset-2" onClick={() => { setMsg(''); setAcctFor(r); }}>Create login</button>
              </td>
            </tr>))}</tbody>
        </table>
        {filtered.length === 0 && <p className="text-sm text-gray-500 text-center py-8">No stations match this province/search.</p>}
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
