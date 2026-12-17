'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { Badge, Button, Card, Empty, ErrorBanner, inputClass, Notice } from '@/components/ui';
import { useMe } from '@/hooks/useRole';
import {
  AdminIncident, AdminStation, AvailabilityStatus, fmtDateTime, rpc, statusLabel,
} from '@/services/admin';
import { supabaseBrowser } from '@/services/supabase';

const ACTIVE = ['received', 'verified', 'station_assigned', 'dispatched', 'on_scene'];
const AVAIL_COLOR: Record<string, string> = { available: '#2E7D32', limited: '#F9A825', unavailable: '#9E9E9E', off_duty: '#424242' };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const havKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};

export default function Dispatch() {
  const { me } = useMe();
  const [incidents, setIncidents] = useState<AdminIncident[]>([]);
  const [stations, setStations] = useState<AdminStation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pick, setPick] = useState('');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [sharing, setSharing] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [is3d, setIs3d] = useState(false);

  const mapDiv = useRef<HTMLDivElement>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const markersRef = useRef<Map<string, mapboxgl.Marker>>(new Map());
  const [mapReady, setMapReady] = useState(false);
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? '';

  const load = useCallback(async () => {
    const sb = supabaseBrowser();
    try {
      const [allInc, allSt] = await Promise.all([rpc<AdminIncident[]>('admin_incidents'), rpc<AdminStation[]>('admin_stations')]);
      const active = allInc.filter((i) => ACTIVE.includes(i.status));
      setIncidents(active);
      setStations(allSt);
      setSelectedId((cur) => cur ?? active[0]?.id ?? null);
      const { data } = await sb.from('app_settings').select('value').eq('key', 'share_responder_location').maybeSingle();
      setSharing(String(data?.value) === 'true');
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  // --- Map -------------------------------------------------------------------
  useEffect(() => {
    if (!token || !mapDiv.current || mapRef.current) return;
    mapboxgl.accessToken = token;
    const map = new mapboxgl.Map({ container: mapDiv.current, style: 'mapbox://styles/mapbox/streets-v12', center: [124.85, 6.65], zoom: 7.4 });
    map.addControl(new mapboxgl.NavigationControl({ visualizePitch: false }), 'top-right');
    map.on('load', () => {
      try {
        map.addLayer({
          id: '3d-buildings', source: 'composite', 'source-layer': 'building',
          filter: ['==', 'extrude', 'true'] as unknown as mapboxgl.FilterSpecification,
          type: 'fill-extrusion', minzoom: 14,
          paint: {
            'fill-extrusion-color': '#aab3c0', 'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': ['get', 'min_height'], 'fill-extrusion-opacity': 0.75,
          },
          layout: { visibility: 'none' },
        } as mapboxgl.LayerSpecification);
      } catch { /* style has no building layer here — 2D still works */ }
      try {
        map.addSource('route-line', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        map.addLayer({
          id: 'route-line-layer', type: 'line', source: 'route-line',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#D32F2F', 'line-width': 3, 'line-dasharray': [2, 1.4] },
        });
      } catch { /* ignore */ }
      setMapReady(true);
    });
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; markersRef.current.clear(); };
  }, [token]);

  const visible = useMemo(
    () => incidents.filter((i) => !search.trim() || `${i.reference_no} ${i.incident_type} ${i.address} ${i.city ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())),
    [incidents, search],
  );
  const selected = incidents.find((i) => i.id === selectedId) ?? null;
  const signature = [...stations.map((s) => `${s.id}:${s.status}`).join(','), '|', visible.map((i) => `${i.id}:${i.status}`).join(',')].join('');

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    for (const m of markersRef.current.values()) m.remove();
    markersRef.current.clear();
    const dot = (color: string, ring: string) => {
      const el = document.createElement('div');
      el.style.cssText = `width:22px;height:22px;border-radius:9999px;background:${color};border:3px solid ${ring};box-shadow:0 1px 4px rgba(0,0,0,.45);cursor:pointer`;
      return el;
    };
    for (const s of stations) {
      if (s.lat == null || s.lng == null) continue;
      const el = dot(AVAIL_COLOR[s.status] ?? '#9E9E9E', '#fff');
      el.title = s.official_name;
      const mk = new mapboxgl.Marker({ element: el }).setLngLat([s.lng, s.lat])
        .setPopup(new mapboxgl.Popup({ offset: 16 }).setHTML(`<strong>${esc(s.official_name)}</strong><br>${esc(s.city)}, ${esc(s.province)}<br>Status: ${esc(statusLabel(s.status))} · ${s.trucks_available} trucks · ${s.personnel_available} crew${s.phone ? `<br>Hotline: ${esc(s.phone)}` : ''}`))
        .addTo(map);
      markersRef.current.set(`st-${s.id}`, mk);
    }
    for (const i of incidents) {
      if (i.lat == null || i.lng == null) continue;
      const el = dot('#D32F2F', i.id === selectedId ? '#FFD54F' : '#fff');
      el.title = `${i.reference_no} · ${i.incident_type}`;
      const mk = new mapboxgl.Marker({ element: el }).setLngLat([i.lng, i.lat])
        .setPopup(new mapboxgl.Popup({ offset: 16 }).setHTML(`<strong>${esc(i.reference_no)}</strong> · ${esc(i.incident_type)}<br>${esc(i.address)}<br>Status: ${esc(statusLabel(i.status))}`))
        .addTo(map);
      el.addEventListener('click', () => setSelectedId(i.id));
      markersRef.current.set(`inc-${i.id}`, mk);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, mapReady]);

  // Estimated straight line: nearest available covering station → selected incident.
  useEffect(() => {
    const map = mapRef.current;
    const src = map?.getSource('route-line') as mapboxgl.GeoJSONSource | undefined;
    if (!map || !mapReady || !src) return;
    let feature = null;
    if (selected?.lat != null && selected?.lng != null) {
      const cands = stations.filter((s) => s.lat != null && s.lng != null && s.is_active && s.is_verified && ['available', 'limited'].includes(s.status) && (selected.city == null || s.city === selected.city));
      const from = selected.active_station_id ? stations.find((s) => s.id === selected.active_station_id) : cands.sort((a, b) => havKm(a as never, { lat: selected.lat!, lng: selected.lng! }) - havKm(b as never, { lat: selected.lat!, lng: selected.lng! }))[0];
      if (from?.lat != null && from?.lng != null) {
        feature = {
          type: 'Feature' as const, properties: {},
          geometry: { type: 'LineString' as const, coordinates: [[from.lng!, from.lat!], [selected.lng!, selected.lat!]] },
        };
      }
    }
    src.setData({ type: 'FeatureCollection', features: feature ? [feature] : [] } as never);
  }, [selectedId, stations, mapReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // Frame the selected incident.
  useEffect(() => {
    const map = mapRef.current;
    if (map && mapReady && selected?.lat != null && selected?.lng != null) {
      map.flyTo({ center: [selected.lng!, selected.lat!], zoom: Math.max(map.getZoom(), 12), duration: 700 });
    }
  }, [selectedId, mapReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle3d = () => {
    const map = mapRef.current;
    const next = !is3d;
    setIs3d(next);
    if (!map) return;
    try { map.setLayoutProperty('3d-buildings', 'visibility', next ? 'visible' : 'none'); } catch { /* layer absent */ }
    map.easeTo({ pitch: next ? 55 : 0, zoom: next ? Math.max(map.getZoom(), 15) : map.getZoom(), duration: 700 });
  };

  // --- Actions -----------------------------------------------------------------
  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true); setError(''); setNotice(null);
    try { await fn(); await load(); setPick(''); setNote(''); setNotice(label); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const toggleSharing = () => run(sharing ? 'Responder location sharing disabled.' : 'Responder location sharing enabled.',
    async () => { const v = await rpc<boolean>('set_responder_location_sharing', { p_enabled: !sharing }); setSharing(v); });

  const saveAvailability = (s: AdminStation, patch: Partial<AdminStation>) =>
    run(`Availability updated for ${s.official_name}.`, () =>
      rpc('set_station_availability', {
        p_station: s.id,
        p_status: patch.status ?? s.status,
        p_trucks: patch.trucks_available ?? s.trucks_available,
        p_personnel: patch.personnel_available ?? s.personnel_available,
      }));

  const available = stations.filter((s) => s.status === 'available' || s.status === 'limited');
  const trucks = stations.reduce((n, s) => n + s.trucks_available, 0);
  const crew = stations.reduce((n, s) => n + s.personnel_available, 0);
  const awaiting = incidents.filter((i) => ['received', 'verified'].includes(i.status));
  const covering = selected ? stations.filter((s) => s.is_active && s.is_verified && (selected.city == null || s.city === selected.city)) : stations.filter((s) => s.is_active && s.is_verified);
  const outsideAor = selected ? stations.filter((s) => s.is_active && s.is_verified && selected.city != null && s.city !== selected.city) : [];

  return (
    <main className="h-full flex flex-col overflow-hidden p-3 gap-3">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 shrink-0">
        <h1 className="text-lg font-black text-gray-800">Dispatch console</h1>
        <span className="text-xs text-gray-500">
          <b className="text-emerald-600">{available.length}</b>/{stations.filter((s) => s.is_active).length} stations ready · {trucks} trucks · {crew} crew · <b className="text-red-600">{awaiting.length}</b> awaiting a station
        </span>
        <span className="ml-auto flex items-center gap-2">
          <span className="text-[11px] text-gray-500 hidden md:inline">Responder GPS sharing: <b className={sharing ? 'text-emerald-600' : 'text-gray-600'}>{sharing == null ? '—' : sharing ? 'ON' : 'OFF'}</b> (admin)</span>
          <Button variant={sharing ? 'danger' : 'secondary'} onClick={toggleSharing} disabled={me?.role_id !== 4 || busy}>{sharing ? 'Disable GPS sharing' : 'Enable GPS sharing'}</Button>
          <Button variant="ghost" onClick={load} disabled={loading}>{loading ? '…' : 'Refresh'}</Button>
        </span>
      </header>

      <ErrorBanner message={error} />
      <Notice message={notice} />

      <div className="grid grid-cols-12 gap-3 flex-1 min-h-0">
        {/* Queue rail */}
        <Card className="col-span-12 lg:col-span-3 flex flex-col min-h-0 overflow-hidden">
          <div className="p-2.5 border-b border-gray-100 shrink-0">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter queue…" className={`${inputClass} w-full`} />
            <p className="text-[11px] text-gray-500 mt-1.5">{visible.length} active · {awaiting.length} awaiting station</p>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {visible.length === 0 ? <Empty>{loading ? 'Loading…' : 'No active incidents. 🎉'}</Empty> : visible.map((i) => (
              <button key={i.id} onClick={() => { setSelectedId(i.id); setPick(''); setNote(''); }}
                className={`w-full text-left px-3 py-2.5 border-b border-gray-100 hover:bg-red-50/60 ${i.id === selectedId ? 'bg-red-50 border-l-4 border-l-red-600' : 'border-l-4 border-l-transparent'}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold text-gray-500">{i.reference_no}</span>
                  <Badge status={i.status} />
                </span>
                <span className="block font-bold text-sm text-gray-800 mt-0.5">{i.incident_type}</span>
                <span className="block text-[11px] text-gray-500 truncate">{i.address}{i.city ? `, ${i.city}` : ''}</span>
                <span className="block text-[11px] text-gray-400 mt-0.5">{fmtDateTime(i.created_at)}{i.active_station ? ` · ${i.active_station}` : ''}</span>
              </button>
            ))}
          </div>
        </Card>

        {/* Map */}
        <Card className="col-span-12 lg:col-span-6 relative overflow-hidden min-h-[300px] p-0">
          <div ref={mapDiv} className="absolute inset-0" />
          {!token && <div className="absolute inset-0 grid place-items-center text-sm text-gray-500">Map token not configured (NEXT_PUBLIC_MAPBOX_TOKEN).</div>}
          <button onClick={toggle3d} className={`absolute top-2 left-2 rounded-lg px-3 py-1.5 text-xs font-bold shadow ${is3d ? 'bg-red-600 text-white' : 'bg-white text-gray-700'}`}>
            {is3d ? '3D buildings ON' : 'View 3D'}
          </button>
          <div className="absolute bottom-2 left-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-full bg-white/90 px-3 py-1 text-[11px] font-semibold text-gray-600 shadow">
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" /> Incident</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" /> Available</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Limited</span>
            <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-gray-400 inline-block" /> Unavailable</span>
            <span className="text-gray-400">Dashed = nearest available station (straight-line estimate)</span>
          </div>
        </Card>

        {/* Detail + availability rail */}
        <div className="col-span-12 lg:col-span-3 flex flex-col gap-3 min-h-0">
          <Card className="p-3 shrink-0">
            {!selected ? <Empty>Select an incident from the queue.</Empty> : (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-[11px] font-bold text-gray-500">{selected.reference_no} · {fmtDateTime(selected.created_at)}</p>
                    <h2 className="font-black text-gray-800 leading-tight">{selected.incident_type}</h2>
                  </div>
                  <Badge status={selected.status} />
                </div>
                <p className="text-xs text-gray-600">{selected.address}{selected.city ? `, ${selected.city}` : ''}</p>
                <p className="text-xs text-gray-500">{selected.reporter_name} · {selected.reporter_phone}</p>
                {selected.active_station && <p className="text-[11px] text-gray-600">Responding: <b>{selected.active_station}</b> ({statusLabel(selected.active_assignment_status ?? 'pending')})</p>}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {selected.status === 'received' && (
                    <Button variant="secondary" disabled={busy} onClick={() => run('Report verified.', () => rpc('update_incident_status', { p_incident: selected.id, p_status: 'verified' }))}>Verify</Button>
                  )}
                  <Button variant="danger" disabled={busy} onClick={() => window.confirm('Resolve this incident?') && run('Incident resolved.', () => rpc('update_incident_status', { p_incident: selected.id, p_status: 'resolved' }))}>Resolve</Button>
                  <Button variant="danger" disabled={busy} onClick={() => window.confirm('Mark this report as a false alarm?') && run('Marked as false alarm.', () => rpc('update_incident_status', { p_incident: selected.id, p_status: 'false_alarm' }))}>False alarm</Button>
                </div>
                <div className="pt-1">
                  <select value={pick} onChange={(e) => setPick(e.target.value)} className={`${inputClass} w-full`} disabled={selected.status === 'received'}>
                    <option value="">{selected.status === 'received' ? 'Verify first…' : 'Station (within AOR)…'}</option>
                    {covering.map((s) => <option key={s.id} value={s.id}>{s.official_name} — {statusLabel(s.status)} · {s.trucks_available} trucks</option>)}
                    {outsideAor.length > 0 && (
                      <optgroup label="Outside this incident's AOR">
                        {outsideAor.map((s) => <option key={s.id} value={s.id} disabled>{s.official_name} ({s.city}) — outside AOR</option>)}
                      </optgroup>
                    )}
                  </select>
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the station (optional)" className={`${inputClass} w-full mt-1.5`} />
                  <Button className="w-full mt-1.5" disabled={busy || !pick || selected.status === 'received'}
                    onClick={() => run('Station dispatched.', () => rpc('dispatch_incident', { p_incident: selected.id, p_station: pick, p_note: note || null }))}>
                    {busy ? 'Working…' : 'Dispatch station'}
                  </Button>
                </div>
              </div>
            )}
          </Card>

          <Card className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="px-3 py-2 border-b border-gray-100 shrink-0 flex items-center justify-between">
              <h3 className="font-bold text-gray-800 text-sm">Availability</h3>
              <span className="text-[11px] text-gray-400">Changes save immediately</span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              {stations.map((s) => (
                <AvailRow key={s.id} station={s} onSave={saveAvailability} busy={busy} />
              ))}
              {stations.length === 0 && <Empty>{loading ? 'Loading…' : 'No stations.'}</Empty>}
            </div>
          </Card>
        </div>
      </div>
    </main>
  );
}

function AvailRow({ station, onSave, busy }: {
  station: AdminStation;
  onSave: (s: AdminStation, patch: Partial<AdminStation>) => void;
  busy: boolean;
}) {
  const [status, setStatus] = useState<AvailabilityStatus>(station.status);
  const [trucks, setTrucks] = useState(String(station.trucks_available));
  const [personnel, setPersonnel] = useState(String(station.personnel_available));
  useEffect(() => {
    setStatus(station.status); setTrucks(String(station.trucks_available)); setPersonnel(String(station.personnel_available));
  }, [station]);
  return (
    <div className="px-3 py-2 border-b border-gray-100 hover:bg-gray-50">
      <p className="text-xs font-bold text-gray-800 truncate">{station.official_name} <span className="font-normal text-gray-400">· {station.city}</span></p>
      <div className="flex items-center gap-1.5 mt-1">
        <select value={status} disabled={busy} onChange={(e) => { const v = e.target.value as AvailabilityStatus; setStatus(v); onSave(station, { status: v }); }}
          className="border rounded px-1.5 py-1 text-[11px] bg-white flex-1 min-w-0">
          {['available', 'limited', 'unavailable', 'off_duty'].map((v) => <option key={v} value={v}>{statusLabel(v)}</option>)}
        </select>
        <input type="number" min={0} value={trucks} disabled={busy} onChange={(e) => setTrucks(e.target.value)}
          onBlur={() => onSave(station, { trucks_available: Number(trucks) || 0 })} title="Trucks available"
          className="w-12 border rounded px-1.5 py-1 text-[11px] text-center" />
        <span className="text-[10px] text-gray-400">trucks</span>
        <input type="number" min={0} value={personnel} disabled={busy} onChange={(e) => setPersonnel(e.target.value)}
          onBlur={() => onSave(station, { personnel_available: Number(personnel) || 0 })} title="Personnel available"
          className="w-12 border rounded px-1.5 py-1 text-[11px] text-center" />
        <span className="text-[10px] text-gray-400">crew</span>
      </div>
    </div>
  );
}
