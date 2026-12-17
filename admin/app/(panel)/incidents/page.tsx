'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBanner, Field, inputClass, Notice } from '@/components/ui';
import {
  AdminIncident, AdminStation, AssignmentStatus, fmtDateTime, IncidentStatus, rpc, statusLabel, timeAgo,
} from '@/services/admin';
import { supabaseBrowser } from '@/services/supabase';

type Assignment = {
  id: string; station_id: string; status: AssignmentStatus;
  assigned_at: string; accepted_at: string | null; dispatched_at: string | null;
  on_scene_at: string | null; completed_at: string | null;
};
type HistoryRow = { id: number; status: IncidentStatus; note: string | null; created_at: string; changed_by: string | null };
type Attachment = { id: string; storage_path: string; mime_type: string | null };
type Signed = Attachment & { url: string | null };

const FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'received', label: 'Received' },
  { key: 'station_assigned', label: 'Assigned' },
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'on_scene', label: 'On scene' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'closed', label: 'Closed / cancelled' },
];

const ACTIVE: IncidentStatus[] = ['received', 'verified', 'station_assigned', 'dispatched', 'on_scene'];

export default function Incidents() {
  const [rows, setRows] = useState<AdminIncident[]>([]);
  const [stations, setStations] = useState<AdminStation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [photos, setPhotos] = useState<Signed[]>([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [stationPick, setStationPick] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const stationName = useMemo(() => {
    const map = new Map(stations.map((s) => [s.id, s.official_name]));
    return (id: string | null) => (id ? map.get(id) ?? 'Station' : '—');
  }, [stations]);

  const load = useCallback(async () => {
    const sb = supabaseBrowser();
    try {
      const [incidents, stationRows] = await Promise.all([
        rpc<AdminIncident[]>('admin_incidents'),
        rpc<AdminStation[]>('admin_stations'),
      ]);
      setRows(incidents);
      setStations(stationRows);
      setSelectedId((current) => current ?? incidents[0]?.id ?? null);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
    void sb;
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    const sb = supabaseBrowser();
    const [h, a, att] = await Promise.all([
      sb.from('incident_status_history').select('id,status,note,created_at,changed_by').eq('incident_id', id).order('id'),
      sb.from('incident_assignments').select('id,station_id,status,assigned_at,accepted_at,dispatched_at,on_scene_at,completed_at').eq('incident_id', id).order('assigned_at'),
      sb.from('incident_attachments').select('id,storage_path,mime_type').eq('incident_id', id).order('created_at'),
    ]);
    if (h.error || a.error) setError((h.error ?? a.error)!.message);
    setHistory((h.data as HistoryRow[]) ?? []);
    setAssignments((a.data as Assignment[]) ?? []);
    const list = (att.data as Attachment[]) ?? [];
    const signed = await Promise.all(list.map(async (x) => {
      const { data } = await sb.storage.from('incident-photos').createSignedUrl(x.storage_path, 600);
      return { ...x, url: data?.signedUrl ?? null };
    }));
    setPhotos(signed);
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (selectedId) { setStationPick(''); setNote(''); loadDetail(selectedId); }
  }, [selectedId, loadDetail]);

  useEffect(() => {
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      await fn();
      await load();
      if (selectedId) await loadDetail(selectedId);
      setNotice(label);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const visible = rows.filter((r) => {
    if (filter === 'active' && !ACTIVE.includes(r.status)) return false;
    if (filter === 'closed' && !['resolved', 'false_alarm', 'cancelled'].includes(r.status)) return false;
    if (!['all', 'active', 'closed'].includes(filter) && r.status !== filter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return [r.reference_no, r.incident_type, r.address, r.reporter_name, r.city, r.active_station]
        .filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    }
    return true;
  });

  const dispatchable = stations.filter((s) => s.is_active && s.is_verified && s.status !== 'off_duty');

  return (
    <main className="h-full overflow-y-auto p-4 space-y-3">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-800">Incidents</h1>
          <p className="text-sm text-gray-500">Verify reports, dispatch stations and follow each response timeline.</p>
        </div>
        <div className="flex gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search reference, address, reporter…" className={`${inputClass} w-72`} />
          <Button variant="ghost" onClick={() => load()} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</Button>
        </div>
      </header>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f.key} onClick={() => setFilter(f.key)}
            className={`rounded-full px-3 py-1 text-xs font-bold border ${filter === f.key ? 'bg-gray-800 text-white border-gray-800' : 'bg-white text-gray-600 border-gray-300 hover:border-gray-400'}`}>
            {f.label}
          </button>
        ))}
        <span className="ml-auto text-xs text-gray-500 self-center">{visible.length} incident{visible.length === 1 ? '' : 's'}</span>
      </div>

      <ErrorBanner message={error} />
      <Notice message={notice} />

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <Card className="xl:col-span-3 overflow-hidden">
          <div className="max-h-[72vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-gray-50 text-left text-[11px] uppercase tracking-wide text-gray-500 z-10">
                <tr><th className="p-3">Reference</th><th>Type / location</th><th>Station</th><th>Status</th><th>Age</th></tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.id} onClick={() => setSelectedId(r.id)}
                    className={`border-t border-gray-100 cursor-pointer hover:bg-red-50/40 ${selectedId === r.id ? 'bg-red-50' : ''}`}>
                    <td className="p-3 align-top">
                      <p className="font-mono text-xs font-bold">{r.reference_no}</p>
                      <p className="text-[11px] text-gray-500">{fmtDateTime(r.created_at)}</p>
                    </td>
                    <td className="py-2 align-top">
                      <p className="font-semibold text-gray-800">{r.incident_type}</p>
                      <p className="text-[11px] text-gray-500 max-w-[260px] truncate">{r.address}</p>
                    </td>
                    <td className="text-xs align-top text-gray-600">{r.active_station ?? '—'}</td>
                    <td className="align-top"><Badge status={r.status} /></td>
                    <td className="text-[11px] text-gray-500 align-top whitespace-nowrap">{timeAgo(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {visible.length === 0 && <Empty>{loading ? 'Loading incidents…' : 'No incidents match this filter.'}</Empty>}
          </div>
        </Card>

        <div className="xl:col-span-2 space-y-3">
          {!selected ? <Card className="p-6"><Empty>Select an incident to manage it.</Empty></Card> : (
            <>
              <Card className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-bold text-gray-500">{selected.reference_no}</p>
                    <h2 className="text-xl font-black text-gray-800">{selected.incident_type}</h2>
                  </div>
                  <Badge status={selected.status} />
                </div>
                <p className="text-sm text-gray-600">{selected.description}</p>
                <div className="text-xs text-gray-600 space-y-1">
                  <p><span className="font-bold text-gray-800">Address:</span> {selected.address}{selected.barangay_text ? `, ${selected.barangay_text}` : ''}{selected.city ? `, ${selected.city}` : ''}</p>
                  <p><span className="font-bold text-gray-800">Reporter:</span> {selected.reporter_name} · {selected.reporter_phone}</p>
                  <p><span className="font-bold text-gray-800">Received:</span> {fmtDateTime(selected.created_at)}{selected.resolved_at ? ` · resolved ${fmtDateTime(selected.resolved_at)}` : ''}</p>
                  {selected.verified_by && <p><span className="font-bold text-gray-800">Verified:</span> yes</p>}
                </div>
                {selected.lat != null && selected.lng != null && (
                  <a href={`https://www.google.com/maps/search/?api=1&query=${selected.lat},${selected.lng}`} target="_blank" rel="noreferrer"
                    className="inline-block text-xs font-bold text-red-600 hover:underline">Open location in Google Maps →</a>
                )}
                {photos.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {photos.map((p) => p.url
                      ? <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt="Incident attachment" className="h-20 w-20 object-cover rounded-lg border" /></a>
                      : <span key={p.id} className="h-20 w-20 grid place-items-center rounded-lg bg-gray-100 text-[10px] text-gray-500">No preview</span>)}
                  </div>
                )}
              </Card>

              <Card className="p-5 space-y-3">
                <h3 className="font-bold text-gray-800 text-sm">Dispatch</h3>
                {ACTIVE.includes(selected.status) ? (
                  <>
                    <Field label="Station">
                      <select value={stationPick} onChange={(e) => setStationPick(e.target.value)} className={inputClass}>
                        <option value="">Select a station…</option>
                        {dispatchable.map((s) => (
                          <option key={s.id} value={s.id}>{s.official_name} ({s.city}) - {statusLabel(s.status)} · {s.trucks_available} trucks</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Note (optional)">
                      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Instructions for the responding station" className={inputClass} />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={busy || !stationPick || selected.status === 'received'}
                        onClick={() => run('Station dispatched.', () => rpc('dispatch_incident', { p_incident: selected.id, p_station: stationPick, p_note: note || null }))}>
                        Dispatch station
                      </Button>
                      {selected.status === 'received' && (
                        <Button variant="secondary" disabled={busy}
                          onClick={() => run('Report verified.', () => rpc('update_incident_status', { p_incident: selected.id, p_status: 'verified', p_note: note || null }))}>
                          Verify report
                        </Button>
                      )}
                      <Button variant="danger" disabled={busy}
                        onClick={() => window.confirm('Resolve this incident?') && run('Incident resolved.', () => rpc('update_incident_status', { p_incident: selected.id, p_status: 'resolved', p_note: note || null }))}>
                        Resolve
                      </Button>
                      <Button variant="danger" disabled={busy}
                        onClick={() => window.confirm('Mark this report as a false alarm?') && run('Marked as false alarm.', () => rpc('update_incident_status', { p_incident: selected.id, p_status: 'false_alarm', p_note: note || null }))}>
                        False alarm
                      </Button>
                      <Button variant="danger" disabled={busy}
                        onClick={() => window.confirm('Cancel this incident?') && run('Incident cancelled.', () => rpc('update_incident_status', { p_incident: selected.id, p_status: 'cancelled', p_note: note || null }))}>
                        Cancel incident
                      </Button>
                    </div>
                    <p className="text-[11px] text-gray-500">A report must be verified before it can be dispatched. Only verified, active stations are listed.</p>
                  </>
                ) : <p className="text-sm text-gray-500">This incident is closed. No further dispatch actions.</p>}
              </Card>

              <Card className="p-5">
                <h3 className="font-bold text-gray-800 text-sm mb-2">Assignments</h3>
                {assignments.length === 0 ? <Empty>No station assigned yet.</Empty> : (
                  <div className="space-y-2">
                    {assignments.map((a) => (
                      <div key={a.id} className="flex items-center justify-between gap-2 border-b border-gray-100 last:border-0 pb-2 last:pb-0">
                        <div>
                          <p className="text-sm font-semibold">{stationName(a.station_id)}</p>
                          <p className="text-[11px] text-gray-500">Assigned {fmtDateTime(a.assigned_at)}{a.dispatched_at ? ` · en route ${fmtDateTime(a.dispatched_at)}` : ''}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge status={a.status} />
                          {!['completed', 'declined'].includes(a.status) && (
                            <Button variant="danger" disabled={busy}
                              onClick={() => window.confirm('Withdraw this station?') && run('Station withdrawn.', () => rpc('cancel_assignment', { p_assignment: a.id, p_note: note || null }))}>
                              Withdraw
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-5">
                <h3 className="font-bold text-gray-800 text-sm mb-2">Timeline</h3>
                {history.length === 0 ? <Empty>No history.</Empty> : (
                  <ol className="space-y-2">
                    {history.map((h) => (
                      <li key={h.id} className="flex gap-3 text-sm">
                        <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-red-500" />
                        <div>
                          <p className="font-semibold text-gray-800">{statusLabel(h.status)} <span className="font-normal text-xs text-gray-500">· {fmtDateTime(h.created_at)}</span></p>
                          {h.note && <p className="text-xs text-gray-500">{h.note}</p>}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
