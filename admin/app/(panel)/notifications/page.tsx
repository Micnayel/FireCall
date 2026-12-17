'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, Empty, ErrorBanner } from '@/components/ui';
import { fmtDateTime } from '@/services/admin';
import { supabaseBrowser } from '@/services/supabase';

type Row = {
  id: string; incident_id: string | null; kind: string;
  title: string | null; body: string | null; is_read: boolean; created_at: string;
};

export default function AdminNotifications() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data, error } = await supabaseBrowser().from('notifications')
      .select('id,incident_id,kind,title,body,is_read,created_at')
      .order('created_at', { ascending: false }).limit(100);
    if (error) setError(error.message);
    setRows((data as Row[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  const open = async (n: Row) => {
    if (!n.is_read) {
      setRows((r) => r.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
      await supabaseBrowser().from('notifications').update({ is_read: true }).eq('id', n.id);
    }
    if (n.incident_id) router.push('/incidents');
  };

  const markAll = async () => {
    setRows((r) => r.map((x) => ({ ...x, is_read: true })));
    await supabaseBrowser().from('notifications').update({ is_read: true }).eq('is_read', false);
  };

  const unread = rows.filter((r) => !r.is_read).length;

  return (
    <main className="h-full overflow-y-auto p-4 space-y-3">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-800">Alerts</h1>
          <p className="text-sm text-gray-500">New reports, status changes and declined assignments addressed to you.</p>
        </div>
        <div className="flex gap-2">
          {unread > 0 && <Button variant="secondary" onClick={markAll}>Mark all read</Button>}
          <Button variant="ghost" onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</Button>
        </div>
      </header>

      <ErrorBanner message={error} />

      <Card className="p-2">
        {rows.length === 0 ? <Empty>{loading ? 'Loading alerts…' : 'No notifications yet.'}</Empty> : (
          <div>
            {rows.map((n) => (
              <button key={n.id} onClick={() => open(n)}
                className={`w-full text-left px-4 py-3 flex items-start gap-3 border-b border-gray-100 last:border-0 hover:bg-gray-50 ${n.is_read ? '' : 'bg-red-50/50'}`}>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-gray-800">{n.title ?? 'FireCall'}</p>
                  {!!n.body && <p className="text-sm text-gray-600">{n.body}</p>}
                  <p className="text-[11px] text-gray-400 mt-0.5">{fmtDateTime(n.created_at)}</p>
                </div>
                <Badge status={n.kind === 'new_report' ? 'received' : n.kind === 'declined' ? 'cancelled' : 'verified'}>{n.kind.replace(/_/g, ' ')}</Badge>
              </button>
            ))}
          </div>
        )}
      </Card>
    </main>
  );
}
