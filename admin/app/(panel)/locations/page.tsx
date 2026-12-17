'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBanner, Field, inputClass, Notice } from '@/components/ui';
import { useMe } from '@/hooks/useRole';
import { rpc } from '@/services/admin';
import { supabaseBrowser } from '@/services/supabase';

type Province = { id: number; name: string; is_huc: boolean };
type City = { id: number; name: string; province_id: number; is_city: boolean; psgc_code: string | null };
type Barangay = { id: number; name: string; city_municipality_id: number; psgc_code: string | null };
type Station = { id: string; city_id: number };

export default function Locations() {
  const { me } = useMe();
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [barangays, setBarangays] = useState<Barangay[]>([]);
  const [stations, setStations] = useState<Station[]>([]);
  const [provinceFilter, setProvinceFilter] = useState<'all' | number>('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [newCity, setNewCity] = useState({ province: '', name: '', psgc: '', isCity: false });
  const [cityBusy, setCityBusy] = useState(false);

  const load = useCallback(async () => {
    const sb = supabaseBrowser();
    try {
      const [p, c, b, s] = await Promise.all([
        sb.from('provinces').select('id,name,is_huc').order('name'),
        sb.from('cities_municipalities').select('id,name,province_id,is_city,psgc_code').order('name'),
        sb.from('barangays').select('id,name,city_municipality_id,psgc_code').order('name'),
        sb.from('fire_stations_public').select('id,city_id'),
      ]);
      const first = p.error ?? c.error ?? b.error ?? s.error;
      if (first) throw new Error(first.message);
      setProvinces((p.data as Province[]) ?? []);
      setCities((c.data as City[]) ?? []);
      setBarangays((b.data as Barangay[]) ?? []);
      setStations((s.data as Station[]) ?? []);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const isAdmin = me?.role_id === 4;

  const byCity = useMemo(() => {
    const map = new Map<number, Barangay[]>();
    for (const b of barangays) {
      const list = map.get(b.city_municipality_id) ?? [];
      list.push(b);
      map.set(b.city_municipality_id, list);
    }
    return map;
  }, [barangays]);

  const stationCount = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of stations) map.set(s.city_id, (map.get(s.city_id) ?? 0) + 1);
    return map;
  }, [stations]);

  const cityName = useMemo(() => new Map(cities.map((c) => [c.id, c.name])), [cities]);
  const provinceName = useMemo(() => new Map(provinces.map((p) => [p.id, p.name])), [provinces]);

  const visibleCities = cities.filter((c) => {
    if (provinceFilter !== 'all' && c.province_id !== provinceFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    if (c.name.toLowerCase().includes(q)) return true;
    return (byCity.get(c.id) ?? []).some((b) => b.name.toLowerCase().includes(q));
  });

  const addCity = async (e: React.FormEvent) => {
    e.preventDefault();
    setCityBusy(true); setError(null); setNotice(null);
    try {
      if (!newCity.province) throw new Error('Choose a province.');
      await rpc('admin_add_city', {
        p_province: Number(newCity.province), p_name: newCity.name,
        p_psgc: newCity.psgc || null, p_is_city: newCity.isCity,
      });
      setNewCity({ province: newCity.province, name: '', psgc: '', isCity: false });
      await load();
      setNotice('City / municipality added.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCityBusy(false);
    }
  };

  return (
    <main className="h-full overflow-y-auto p-4 space-y-3">
      <header>
        <h1 className="text-2xl font-black text-gray-800">Locations</h1>
        <p className="text-sm text-gray-500">Region XII geographic directory used by reports, stations and the barangay picker.</p>
      </header>

      <ErrorBanner message={error} />
      <Notice message={notice} />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Provinces</p><p className="text-3xl font-black text-gray-800">{provinces.length}</p></Card>
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Cities / municipalities</p><p className="text-3xl font-black text-gray-800">{cities.length}</p></Card>
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Barangays loaded</p><p className="text-3xl font-black text-gray-800">{barangays.length}</p></Card>
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Cities with no barangays</p><p className="text-3xl font-black text-amber-600">{cities.filter((c) => !byCity.get(c.id)?.length).length}</p></Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
        <Card className="xl:col-span-3 p-5 space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <h2 className="font-bold text-gray-800 mr-auto">Directory</h2>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search city or barangay…" className={`${inputClass} w-60`} />
            <select value={String(provinceFilter)} onChange={(e) => setProvinceFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))} className={`${inputClass} w-48`}>
              <option value="all">All provinces</option>
              {provinces.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          {visibleCities.length === 0 ? <Empty>{loading ? 'Loading directory…' : 'No locations match.'}</Empty> : (
            <div className="space-y-2">
              {visibleCities.map((city) => {
                const list = (byCity.get(city.id) ?? []).filter((b) => !search.trim() || city.name.toLowerCase().includes(search.trim().toLowerCase()) || b.name.toLowerCase().includes(search.trim().toLowerCase()));
                const open = expanded.includes(city.id);
                return (
                  <div key={city.id} className="rounded-xl border border-gray-200">
                    <button onClick={() => setExpanded((x) => open ? x.filter((id) => id !== city.id) : [...x, city.id])}
                      className="w-full flex flex-wrap items-center gap-2 p-3 text-left hover:bg-gray-50">
                      <span className="font-semibold text-gray-800">{city.name}</span>
                      <Badge status={city.is_city ? 'verified' : 'false_alarm'}>{city.is_city ? 'City' : 'Municipality'}</Badge>
                      <span className="text-[11px] text-gray-500">{provinceName.get(city.province_id)} · {list.length} barangay{list.length === 1 ? '' : 's'} · {stationCount.get(city.id) ?? 0} station{(stationCount.get(city.id) ?? 0) === 1 ? '' : 's'}{city.psgc_code ? ` · PSGC ${city.psgc_code}` : ''}</span>
                      <span className="ml-auto text-xs text-gray-500">{open ? 'Hide' : 'Manage'}</span>
                    </button>
                    {open && <CityEditor city={city} barangays={list} isAdmin={isAdmin} onChanged={load} onError={setError} setNotice={setNotice} />}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3 self-start">
          <h2 className="font-bold text-gray-800">Add city / municipality</h2>
          {!isAdmin ? <p className="text-sm text-gray-500">Only administrators can change the geographic directory.</p> : (
            <form onSubmit={addCity} className="space-y-2">
              <Field label="Province">
                <select value={newCity.province} onChange={(e) => setNewCity({ ...newCity, province: e.target.value })} className={inputClass} required>
                  <option value="">Select province…</option>
                  {provinces.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Name"><input value={newCity.name} onChange={(e) => setNewCity({ ...newCity, name: e.target.value })} className={inputClass} required /></Field>
              <Field label="PSGC code (optional)"><input value={newCity.psgc} onChange={(e) => setNewCity({ ...newCity, psgc: e.target.value })} className={inputClass} /></Field>
              <label className="flex items-center gap-2 text-xs font-semibold text-gray-600">
                <input type="checkbox" checked={newCity.isCity} onChange={(e) => setNewCity({ ...newCity, isCity: e.target.checked })} /> This is a city
              </label>
              <Button type="submit" disabled={cityBusy}>{cityBusy ? 'Adding…' : 'Add location'}</Button>
            </form>
          )}
          <p className="text-[11px] text-gray-500">Barangays are loaded per city. Until a city has barangays, mobile reports keep using the free-text barangay field.</p>
        </Card>
      </div>
    </main>
  );
}

function CityEditor({ city, barangays, isAdmin, onChanged, onError, setNotice }: {
  city: City; barangays: Barangay[]; isAdmin: boolean;
  onChanged: () => Promise<void>; onError: (m: string) => void; setNotice: (m: string) => void;
}) {
  const [name, setName] = useState('');
  const [psgc, setPsgc] = useState('');
  const [bulk, setBulk] = useState('');
  const [busy, setBusy] = useState(false);

  const addOne = async () => {
    setBusy(true); onError('');
    try {
      await rpc('admin_add_barangay', { p_city: city.id, p_name: name, p_psgc: psgc || null });
      setName(''); setPsgc('');
      await onChanged();
      setNotice(`Barangay added to ${city.name}.`);
    } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  };

  const addBulk = async () => {
    const names = bulk.split(/[\n,;]+/).map((x) => x.trim()).filter((x) => x.length >= 2);
    const existing = new Set(barangays.map((b) => b.name.toLowerCase()));
    const fresh = names.filter((n) => !existing.has(n.toLowerCase()));
    if (fresh.length === 0) { onError('No new barangay names found.'); return; }
    setBusy(true); onError('');
    let added = 0;
    try {
      for (const n of fresh) { await rpc('admin_add_barangay', { p_city: city.id, p_name: n }); added += 1; }
      setBulk('');
      await onChanged();
      setNotice(`${added} barangay${added === 1 ? '' : 's'} added to ${city.name}.`);
    } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="border-t border-gray-100 p-3 space-y-2 bg-gray-50/60 rounded-b-xl">
      <div className="flex flex-wrap gap-2 max-h-40 overflow-auto">
        {barangays.length === 0 ? <p className="text-xs text-gray-500 py-2">No barangays loaded{isAdmin ? ' — add them below.' : '.'}</p>
          : barangays.map((b) => <span key={b.id} className="rounded-full bg-white border border-gray-200 px-2 py-0.5 text-[11px] text-gray-700">{b.name}{b.psgc_code ? ` · ${b.psgc_code}` : ''}</span>)}
      </div>
      {isAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
          <div className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Barangay name" className={inputClass} />
            <input value={psgc} onChange={(e) => setPsgc(e.target.value)} placeholder="PSGC" className={`${inputClass} w-28`} />
            <Button onClick={addOne} disabled={busy || name.trim().length < 2}>Add</Button>
          </div>
          <div className="flex gap-2">
            <textarea value={bulk} onChange={(e) => setBulk(e.target.value)} rows={1} placeholder="Paste many names (one per line or comma-separated)" className={inputClass} />
            <Button variant="secondary" onClick={addBulk} disabled={busy || !bulk.trim()}>Add all</Button>
          </div>
        </div>
      )}
    </div>
  );
}
