'use client';
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBanner, Stat } from '@/components/ui';
import { AdminIncident, fmtDateTime, LabelCount, ReportData, rpc, statusLabel } from '@/services/admin';

const PRESETS = [{ days: 7, label: 'Last 7 days' }, { days: 30, label: 'Last 30 days' }, { days: 90, label: 'Last 90 days' }];

function isoDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function bounds(from: string, to: string): { fromIso: string; toIso: string } {
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  end.setDate(end.getDate() + 1); // exclusive upper bound
  return { fromIso: start.toISOString(), toIso: end.toISOString() };
}

export default function Reports() {
  const today = new Date();
  const startDefault = new Date(); startDefault.setDate(startDefault.getDate() - 30);
  const [from, setFrom] = useState(isoDay(startDefault));
  const [to, setTo] = useState(isoDay(today));
  const [preset, setPreset] = useState(30);
  const [data, setData] = useState<ReportData | null>(null);
  const [incidents, setIncidents] = useState<AdminIncident[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (fromDay: string, toDay: string) => {
    setLoading(true); setError(null);
    try {
      const { fromIso, toIso } = bounds(fromDay, toDay);
      const [report, rows] = await Promise.all([
        rpc<ReportData>('admin_report', { p_from: fromIso, p_to: toIso }),
        rpc<AdminIncident[]>('admin_incidents', { p_from: fromIso, p_to: toIso }),
      ]);
      setData(report);
      setIncidents(rows);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(from, to); }, [load]); // initial 30-day range

  const applyPreset = (days: number) => {
    const end = new Date();
    const start = new Date(); start.setDate(start.getDate() - days);
    const a = isoDay(start), b = isoDay(end);
    setFrom(a); setTo(b); setPreset(days);
    load(a, b);
  };

  const exportCsv = () => {
    const header = ['Reference', 'Received', 'Type', 'Status', 'Province', 'City', 'Address', 'Reporter', 'Phone', 'Station', 'Resolved'];
    const lines = [header, ...incidents.map((i) => [
      i.reference_no, i.created_at, i.incident_type, i.status, i.province ?? '', i.city ?? '',
      i.address, i.reporter_name, i.reporter_phone, i.assigned_station ?? i.active_station ?? '', i.resolved_at ?? '',
    ])].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','));
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `firecall-incidents-${from}-to-${to}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const maxDaily = Math.max(1, ...(data?.daily.map((d) => d.count) ?? [1]));
  const maxType = Math.max(1, ...(data?.by_type.map((d) => d.count) ?? [1]));

  return (
    <main className="h-full overflow-y-auto p-4 space-y-3">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-800">Reports</h1>
          <p className="text-sm text-gray-500">Incident volume, outcomes and response times for any date range.</p>
        </div>
        <Button variant="ghost" onClick={exportCsv} disabled={!incidents.length}>Export CSV ({incidents.length})</Button>
      </header>

      <Card className="p-4 flex flex-wrap items-end gap-2">
        <div className="flex gap-1 mr-auto">
          {PRESETS.map((p) => (
            <button key={p.days} onClick={() => applyPreset(p.days)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold border ${preset === p.days ? 'bg-gray-800 text-white border-gray-800' : 'bg-white border-gray-300 text-gray-600'}`}>
              {p.label}
            </button>
          ))}
        </div>
        <label className="text-xs font-semibold text-gray-600">From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ml-1 border rounded p-1.5 bg-white" />
        </label>
        <label className="text-xs font-semibold text-gray-600">To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="ml-1 border rounded p-1.5 bg-white" />
        </label>
        <Button onClick={() => { setPreset(-1); load(from, to); }} disabled={loading}>{loading ? 'Running…' : 'Run report'}</Button>
      </Card>

      <ErrorBanner message={error} />

      {!data ? <Empty>{loading ? 'Building report…' : 'No report data.'}</Empty> : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Stat label="Total reports" value={data.total} hint={`${from} → ${to}`} />
            <Stat label="Resolved" value={data.resolved} hint={data.total ? `${Math.round((data.resolved / data.total) * 100)}% of reports` : '—'} tone="green" />
            <Stat label="False alarms" value={data.false_alarm} tone="amber" />
            <Stat label="Still open" value={data.active} tone="red" />
            <Stat label="Avg response" value={data.avg_response_minutes != null ? `${data.avg_response_minutes} min` : '—'} hint="Assignment → en route" tone="blue" />
          </div>

          <Card className="p-5">
            <h2 className="font-bold text-gray-800 mb-3">Daily volume</h2>
            {data.daily.length === 0 ? <Empty>No reports in this range.</Empty> : (
              <div className="flex items-end gap-1 h-32 overflow-x-auto pb-1">
                {data.daily.map((d) => (
                  <div key={d.day} className="flex-1 min-w-[8px] flex flex-col items-center justify-end h-full" title={`${String(d.day).slice(0, 10)}: ${d.count}`}>
                    <span className="text-[9px] text-gray-500 mb-1">{d.count || ''}</span>
                    <div className="w-full rounded-t bg-red-500" style={{ height: `${Math.max(2, (d.count / maxDaily) * 100)}%` }} />
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-between text-[10px] text-gray-500 mt-1"><span>{from}</span><span>{to}</span></div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Breakdown title="By incident type" rows={data.by_type} max={maxType} />
            <Breakdown title="By city / municipality" rows={data.by_city} max={Math.max(1, ...data.by_city.map((x) => x.count))} />
            <Breakdown title="By responding station" rows={data.by_station} max={Math.max(1, ...data.by_station.map((x) => x.count))} />
          </div>

          <Card className="p-5">
            <h2 className="font-bold text-gray-800 mb-2">Status mix</h2>
            <div className="flex flex-wrap gap-2">
              {Object.entries(data.by_status).length === 0 ? <p className="text-sm text-gray-500">No data.</p>
                : Object.entries(data.by_status).sort((a, b) => b[1] - a[1]).map(([s, n]) => (
                  <span key={s} className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs">
                    <Badge status={s} /> <span className="font-black text-gray-800">{n}</span>
                  </span>
                ))}
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="font-bold text-gray-800 mb-2">Recent reports in range</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-[11px] uppercase tracking-wide text-gray-500">
                  <tr><th className="p-2">Reference</th><th>Type</th><th>City</th><th>Status</th><th>Received</th></tr>
                </thead>
                <tbody>
                  {incidents.slice(0, 25).map((i) => (
                    <tr key={i.id} className="border-t border-gray-100">
                      <td className="p-2 font-mono text-xs font-bold">{i.reference_no}</td>
                      <td>{i.incident_type}</td>
                      <td>{i.city ?? '—'}</td>
                      <td><Badge status={i.status}>{statusLabel(i.status)}</Badge></td>
                      <td className="text-xs text-gray-500">{fmtDateTime(i.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {incidents.length === 0 && <Empty>No reports in this range.</Empty>}
            </div>
            {incidents.length > 25 && <p className="text-xs text-gray-500 mt-2">Showing the newest 25 of {incidents.length}. Export CSV for all rows.</p>}
          </Card>
        </>
      )}
    </main>
  );
}

function Breakdown({ title, rows, max }: { title: string; rows: LabelCount[]; max: number }) {
  return (
    <Card className="p-5">
      <h2 className="font-bold text-gray-800 mb-3">{title}</h2>
      {rows.length === 0 ? <Empty>No data.</Empty> : (
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.label}>
              <div className="flex justify-between text-xs"><span className="text-gray-600 truncate">{r.label}</span><span className="font-bold text-gray-800">{r.count}</span></div>
              <div className="h-2 bg-gray-100 rounded mt-1"><div className="h-2 bg-red-400 rounded" style={{ width: `${Math.max(4, (r.count / max) * 100)}%` }} /></div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
