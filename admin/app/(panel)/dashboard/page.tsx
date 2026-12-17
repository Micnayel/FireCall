'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBanner, Stat } from '@/components/ui';
import { DashboardData, fmtDateTime, rpc, statusLabel } from '@/services/admin';

const STATUS_ORDER = ['received', 'verified', 'station_assigned', 'dispatched', 'on_scene', 'resolved', 'false_alarm', 'cancelled'];

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setData(await rpc<DashboardData>('admin_dashboard'));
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

  return (
    <main className="h-full overflow-y-auto p-4 space-y-3">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-800">Dispatch dashboard</h1>
          <p className="text-sm text-gray-500">Region XII fire response overview. Refreshes every 30 seconds.</p>
        </div>
        <Button variant="ghost" onClick={load} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh now'}</Button>
      </header>

      <ErrorBanner message={error} />

      {!data ? (
        <Empty>{loading ? 'Loading dashboard…' : 'No dashboard data.'}</Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Active incidents" value={data.incidents_active} hint={`${data.reported_today} reported today`} tone="red" />
            <Stat label="Awaiting verification" value={data.pending_verification} hint="Received but not verified" tone="amber" />
            <Stat label="Stations ready" value={`${data.stations_available}/${data.stations_total}`} hint={`${data.trucks_available} trucks · ${data.crew_available} crew`} tone="green" />
            <Stat label="Active assignments" value={data.active_assignments} hint={`Avg response ${data.avg_response_minutes ?? '—'} min (30 d)`} tone="blue" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card className="p-5 lg:col-span-2">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-bold text-gray-800">Latest reports</h2>
                <Link href="/incidents" className="text-xs font-bold text-red-600 hover:underline">View all incidents →</Link>
              </div>
              {data.recent.length === 0 ? <Empty>No reports yet.</Empty> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-[11px] uppercase tracking-wide text-gray-500">
                      <tr><th className="pb-2">Reference</th><th>Type</th><th>Location</th><th>Status</th><th>Received</th></tr>
                    </thead>
                    <tbody>
                      {data.recent.map((r) => (
                        <tr key={r.id} className="border-t border-gray-100">
                          <td className="py-2 font-mono text-xs font-bold">{r.reference_no}</td>
                          <td>{r.incident_type}</td>
                          <td className="text-gray-600">{[r.city, r.active_station].filter(Boolean).join(' · ') || r.address}</td>
                          <td><Badge status={r.status} /></td>
                          <td className="text-gray-500 whitespace-nowrap">{fmtDateTime(r.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card className="p-5">
              <h2 className="font-bold text-gray-800 mb-3">Incidents by status</h2>
              <div className="space-y-2">
                {STATUS_ORDER.map((s) => {
                  const n = data.by_status[s] ?? 0;
                  return (
                    <div key={s} className="flex items-center justify-between text-sm">
                      <span className="text-gray-600">{statusLabel(s)}</span>
                      <span className={`font-black ${n ? 'text-gray-800' : 'text-gray-300'}`}>{n}</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 rounded-xl bg-gray-50 p-3 text-xs text-gray-600">
                <p><span className="font-bold text-gray-800">Today:</span> {data.resolved_today} resolved</p>
                <p className="mt-1"><span className="font-bold text-gray-800">Accounts:</span> {data.pending_users} staff request{data.pending_users === 1 ? '' : 's'} waiting</p>
                {data.pending_users > 0 && <Link href="/users" className="inline-block mt-2 font-bold text-red-600">Review requests →</Link>}
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Link href="/dispatch"><Card className="p-4 hover:border-red-300"><p className="font-bold text-gray-800">Dispatch board →</p><p className="text-xs text-gray-500 mt-1">Assign stations and update trucks/crew availability.</p></Card></Link>
            <Link href="/incidents"><Card className="p-4 hover:border-red-300"><p className="font-bold text-gray-800">Incident queue →</p><p className="text-xs text-gray-500 mt-1">Verify, dispatch, close and review the timeline.</p></Card></Link>
            <Link href="/reports"><Card className="p-4 hover:border-red-300"><p className="font-bold text-gray-800">Reports →</p><p className="text-xs text-gray-500 mt-1">Date-range statistics and CSV export.</p></Card></Link>
          </div>
        </>
      )}
    </main>
  );
}
