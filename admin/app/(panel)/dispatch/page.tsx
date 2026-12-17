'use client';
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBanner, inputClass, Notice } from '@/components/ui';
import { useMe } from '@/hooks/useRole';
import {
  AdminIncident, AdminStation, AvailabilityStatus, fmtDateTime, rpc, statusLabel,
} from '@/services/admin';
import { supabaseBrowser } from '@/services/supabase';

const ACTIVE_STATUSES = ['received', 'verified', 'station_assigned', 'dispatched', 'on_scene'];

export default function Dispatch() {
  const { me } = useMe();
  const [incidents, setIncidents] = useState<AdminIncident[]>([]);
  const [stations, setStations] = useState<AdminStation[]>([]);
  const [sharing, setSharing] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const sb = supabaseBrowser();
    try {
      const [allIncidents, allStations] = await Promise.all([
        rpc<AdminIncident[]>('admin_incidents'),
        rpc<AdminStation[]>('admin_stations'),
      ]);
      setIncidents(allIncidents.filter((i) => ACTIVE_STATUSES.includes(i.status)));
      setStations(allStations);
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
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  const available = stations.filter((s) => s.status === 'available' || s.status === 'limited');
  const trucks = stations.reduce((n, s) => n + s.trucks_available, 0);
  const crew = stations.reduce((n, s) => n + s.personnel_available, 0);
  const needsStation = incidents.filter((i) => ['received', 'verified'].includes(i.status));

  const toggleSharing = async () => {
    setError(null); setNotice(null);
    try {
      const next = !sharing;
      await rpc<boolean>('set_responder_location_sharing', { p_enabled: next });
      setSharing(next);
      setNotice(next ? 'Responder location sharing enabled.' : 'Responder location sharing disabled.');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <main className="p-6 space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-800">Dispatch board</h1>
          <p className="text-sm text-gray-500">Assign stations and keep the availability board current. Refreshes every 30 seconds.</p>
        </div>
        <Button variant="ghost" onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</Button>
      </header>

      <ErrorBanner message={error} />
      <Notice message={notice} />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Stations ready</p><p className="text-3xl font-black text-emerald-600">{available.length}<span className="text-base text-gray-400">/{stations.filter((s) => s.is_active).length}</span></p></Card>
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Trucks available</p><p className="text-3xl font-black text-gray-800">{trucks}</p></Card>
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Crew available</p><p className="text-3xl font-black text-gray-800">{crew}</p></Card>
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Awaiting station</p><p className="text-3xl font-black text-red-600">{needsStation.length}</p></Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card className="xl:col-span-2 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-gray-800">Active incidents</h2>
            <span className="text-xs text-gray-500">{incidents.length} open</span>
          </div>
          {incidents.length === 0 ? <Empty>No active incidents.</Empty> : (
            <div className="space-y-2">
              {incidents.map((incident) => (
                <QueueRow key={incident.id} incident={incident} stations={stations}
                  onChanged={async (message) => { setNotice(message); await load(); }}
                  onError={setError} />
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3 self-start">
          <h2 className="font-bold text-gray-800">Responder location sharing</h2>
          <p className="text-sm text-gray-600">
            When enabled, firefighters may broadcast their position every 30 seconds from the Routing assistance screen while responding.
          </p>
          <div className="flex items-center justify-between rounded-xl bg-gray-50 p-3">
            <div>
              <p className="text-xs font-bold text-gray-500 uppercase">Current setting</p>
              <p className={`font-black ${sharing ? 'text-emerald-600' : 'text-gray-500'}`}>{sharing == null ? '—' : sharing ? 'Enabled' : 'Disabled'}</p>
            </div>
            <Button onClick={toggleSharing} disabled={me?.role_id !== 4} variant={sharing ? 'danger' : 'secondary'}>
              {sharing ? 'Disable' : 'Enable'}
            </Button>
          </div>
          {me?.role_id !== 4 && <p className="text-[11px] text-gray-500">Only administrators can change this setting.</p>}
          <div className="rounded-xl border border-gray-200 p-3 text-xs text-gray-600">
            <p className="font-bold text-gray-800 mb-1">Dispatch rules</p>
            <ul className="list-disc pl-4 space-y-1">
              <li>A report must be verified before dispatch.</li>
              <li>Only active, verified stations can receive an assignment.</li>
              <li>The station still accepts or declines from the firefighter app.</li>
              <li>An &quot;available&quot; station needs at least 1 truck and 1 crew member.</li>
            </ul>
          </div>
        </Card>
      </div>

      <Card className="p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-bold text-gray-800">Station availability</h2>
          <span className="text-xs text-gray-500">Changes are written by dispatchers and audit-logged.</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wide text-gray-500">
              <tr>
                <th className="p-2">Station</th><th>Area</th><th>Status</th><th>Trucks</th><th>Crew</th>
                <th>Crew on duty</th><th>Active</th><th>Updated</th><th />
              </tr>
            </thead>
            <tbody>
              {stations.map((s) => (
                <AvailabilityRow key={s.id} station={s}
                  onChanged={async (message) => { setNotice(message); await load(); }}
                  onError={setError} />
              ))}
            </tbody>
          </table>
          {stations.length === 0 && <Empty>{loading ? 'Loading stations…' : 'No stations yet.'}</Empty>}
        </div>
      </Card>
    </main>
  );
}

function QueueRow({ incident, stations, onChanged, onError }: {
  incident: AdminIncident; stations: AdminStation[];
  onChanged: (message: string) => Promise<void>; onError: (message: string) => void;
}) {
  const [pick, setPick] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const options = stations.filter((s) => s.is_active && s.is_verified && s.id !== incident.active_station_id);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true); onError('');
    try { await fn(); setPick(''); setNote(''); await onChanged(label); }
    catch (e) { onError((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="rounded-xl border border-gray-200 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-mono text-[11px] font-bold text-gray-500">{incident.reference_no} · {fmtDateTime(incident.created_at)}</p>
          <p className="font-bold text-gray-800">{incident.incident_type}</p>
          <p className="text-xs text-gray-500">{incident.address}{incident.city ? `, ${incident.city}` : ''}</p>
          {incident.active_station && <p className="text-[11px] text-gray-600 mt-1">Responding: <span className="font-semibold">{incident.active_station}</span> ({statusLabel(incident.active_assignment_status ?? 'pending')})</p>}
        </div>
        <Badge status={incident.status} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {incident.status === 'received' && (
          <Button variant="secondary" disabled={busy}
            onClick={() => run('Report verified.', () => rpc('update_incident_status', { p_incident: incident.id, p_status: 'verified' }))}>
            Verify report
          </Button>
        )}
        <select value={pick} onChange={(e) => setPick(e.target.value)} className={`${inputClass} max-w-xs`} disabled={incident.status === 'received'}>
          <option value="">{incident.status === 'received' ? 'Verify first…' : 'Select station…'}</option>
          {options.map((s) => <option key={s.id} value={s.id}>{s.official_name} ({s.city}) - {statusLabel(s.status)} · {s.trucks_available} trucks</option>)}
        </select>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the station" className={`${inputClass} max-w-[220px]`} />
        <Button disabled={busy || !pick || incident.status === 'received'}
          onClick={() => run('Station dispatched.', () => rpc('dispatch_incident', { p_incident: incident.id, p_station: pick, p_note: note || null }))}>
          Dispatch
        </Button>
      </div>
    </div>
  );
}

function AvailabilityRow({ station, onChanged, onError }: {
  station: AdminStation; onChanged: (message: string) => Promise<void>; onError: (message: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<AvailabilityStatus>(station.status);
  const [trucks, setTrucks] = useState(String(station.trucks_available));
  const [personnel, setPersonnel] = useState(String(station.personnel_available));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStatus(station.status); setTrucks(String(station.trucks_available)); setPersonnel(String(station.personnel_available));
  }, [station]);

  const save = async () => {
    setBusy(true); onError('');
    try {
      await rpc('set_station_availability', {
        p_station: station.id, p_status: status,
        p_trucks: Number(trucks) || 0, p_personnel: Number(personnel) || 0,
      });
      setEditing(false);
      await onChanged(`Availability updated for ${station.official_name}.`);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <tr className="border-t border-gray-100 align-top">
      <td className="p-2">
        <p className="font-semibold text-gray-800">{station.official_name}</p>
        <p className="text-[11px] text-gray-500">{station.is_verified ? 'Verified' : 'Unverified'}{station.is_active ? '' : ' · Inactive'}</p>
      </td>
      <td className="text-xs text-gray-600">{station.city}<br /><span className="text-gray-400">{station.province}</span></td>
      <td><Badge status={station.status} /></td>
      <td>{station.trucks_available}</td>
      <td>{station.personnel_available}</td>
      <td>{station.crew_on_duty}</td>
      <td>{station.active_assignments}</td>
      <td className="text-[11px] text-gray-500 whitespace-nowrap">{station.availability_updated_at ? fmtDateTime(station.availability_updated_at) : '—'}</td>
      <td>
        {editing ? (
          <div className="flex flex-col gap-1 w-36">
            <select value={status} onChange={(e) => setStatus(e.target.value as AvailabilityStatus)} className="border rounded p-1 text-xs">
              {['available', 'limited', 'unavailable', 'off_duty'].map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
            </select>
            <div className="flex gap-1">
              <input type="number" min={0} value={trucks} onChange={(e) => setTrucks(e.target.value)} className="w-1/2 border rounded p-1 text-xs" title="Trucks available" />
              <input type="number" min={0} value={personnel} onChange={(e) => setPersonnel(e.target.value)} className="w-1/2 border rounded p-1 text-xs" title="Personnel available" />
            </div>
            <div className="flex gap-1">
              <Button onClick={save} disabled={busy} className="flex-1">Save</Button>
              <Button variant="ghost" onClick={() => setEditing(false)} disabled={busy}>×</Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
        )}
      </td>
    </tr>
  );
}
