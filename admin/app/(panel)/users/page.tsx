'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBanner, inputClass, Notice } from '@/components/ui';
import { useMe } from '@/hooks/useRole';
import { AdminStation, AdminUser, fmtDate, rpc } from '@/services/admin';
import { supabaseBrowser } from '@/services/supabase';

const slugFor = (name: string) =>
  name.toLowerCase().replace(/city|fire|station/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'station';
type Created = { email: string; password: string; station_name: string };

const ROLES = ['citizen', 'firefighter', 'dispatcher', 'admin'];
const REQUESTABLE = ['firefighter', 'dispatcher'];

export default function Users() {
  const { me, loading: meLoading } = useMe();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [pendingOnly, setPendingOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [stations, setStations] = useState<AdminStation[]>([]);
  const [stationId, setStationId] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      setUsers(await rpc<AdminUser[]>('admin_users'));
      const sts = await rpc<AdminStation[]>('admin_stations');
      setStations(sts);
      setStationId((cur) => cur || sts[0]?.id || '');
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  const pickStation = (id: string) => {
    setStationId(id);
    const st = stations.find((s) => s.id === id);
    if (st) setNewEmail(`${slugFor(st.official_name)}@station.firecall.local`);
  };

  const createStationAdmin = async () => {
    const st = stations.find((s) => s.id === stationId);
    if (!st) return setError('Choose a fire station first.');
    if (!newEmail.trim()) return setError('Enter an email for the station admin account.');
    setCreating(true); setError(null); setCreated(null); setCopied(false);
    try {
      const { data, error: fnErr } = await supabaseBrowser().functions.invoke('create-station-account', {
        body: { station_id: st.id, email: newEmail.trim(), password: newPassword.trim() },
      });
      if (fnErr) throw new Error(fnErr.message);
      if (data?.error) throw new Error(data.error);
      setCreated(data as Created);
      setNewPassword('');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const copyCreated = async () => {
    if (!created) return;
    await navigator.clipboard.writeText(`${created.email} / ${created.password}`).catch(() => undefined);
    setCopied(true);
  };

  useEffect(() => { if (me?.role_id === 4) load(); }, [me, load]);

  const done = async (message: string) => { setNotice(message); setError(null); await load(); };

  const pending = users.filter((u) => u.requested_role && !u.is_verified);
  const staff = users.filter((u) => ['firefighter', 'dispatcher'].includes(u.role));

  const visible = useMemo(() => users.filter((u) => {
    if (pendingOnly && !(u.requested_role && !u.is_verified)) return false;
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return [u.email, u.full_name, u.phone, u.role, u.requested_role]
        .filter(Boolean).some((v) => String(v).toLowerCase().includes(q));
    }
    return true;
  }), [users, pendingOnly, roleFilter, search]);

  if (meLoading) return <main className="p-6"><Empty>Checking your access…</Empty></main>;
  if (me?.role_id !== 4) return <main className="p-6"><Card className="p-6"><Empty>Only administrators can manage users.</Empty></Card></main>;

  return (
    <main className="h-full overflow-y-auto p-4 space-y-3">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-gray-800">Users & approvals</h1>
          <p className="text-sm text-gray-500">Approve staff requests, change roles and deactivate accounts. Admin only.</p>
        </div>
        <Button variant="ghost" onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</Button>
      </header>

      <ErrorBanner message={error} />
      <Notice message={notice} />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">All accounts</p><p className="text-3xl font-black text-gray-800">{users.length}</p></Card>
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Pending requests</p><p className="text-3xl font-black text-amber-600">{pending.length}</p></Card>
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Firefighters</p><p className="text-3xl font-black text-gray-800">{staff.filter((u) => u.role === 'firefighter' && u.is_verified).length}</p></Card>
        <Card className="p-4"><p className="text-[11px] font-bold uppercase text-gray-500">Dispatchers</p><p className="text-3xl font-black text-gray-800">{staff.filter((u) => u.role === 'dispatcher' && u.is_verified).length}</p></Card>
      </div>

      <Card className="p-5">
        <h2 className="font-bold text-gray-800">Fire Station Admin — create station login</h2>
        <p className="text-xs text-gray-500 mt-1 mb-3">
          Creates a verified firefighter account that belongs to exactly one station. It signs in to the mobile
          firefighter app and only sees/responds to incidents in that station&apos;s area of responsibility (its city/municipality).
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="block text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1">Fire station</span>
            <select value={stationId} onChange={(e) => pickStation(e.target.value)} className={`${inputClass} min-w-[240px]`}>
              <option value="">Select a station…</option>
              {stations.map((s) => <option key={s.id} value={s.id}>{s.official_name} — {s.city}{s.crew_accounts > 0 ? ` (${s.crew_accounts} login${s.crew_accounts === 1 ? '' : 's'})` : ''}</option>)}
            </select>
          </label>
          <label className="text-sm flex-1 min-w-[240px]">
            <span className="block text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1">Email</span>
            <input value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="station@station.firecall.local" className={inputClass} />
          </label>
          <label className="text-sm">
            <span className="block text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1">Password (blank = generate)</span>
            <input value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Auto-generate" className={`${inputClass} w-44`} />
          </label>
          <Button onClick={createStationAdmin} disabled={creating || !stationId}>{creating ? 'Creating…' : 'Create Fire Station Admin'}</Button>
        </div>
        {created && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 mt-4 max-w-xl">
            <p className="font-black text-amber-800">Fire Station Admin created for {created.station_name}</p>
            <p className="text-sm text-gray-700 mt-1">Give these credentials to the station now — the password is shown only once:</p>
            <p className="font-mono text-sm mt-2 bg-white rounded-lg border border-amber-200 p-3 break-all">{created.email} / {created.password}</p>
            <div className="flex gap-2 mt-3">
              <Button variant="secondary" onClick={copyCreated}>{copied ? 'Copied ✓' : 'Copy credentials'}</Button>
              <Button variant="ghost" onClick={() => { setCreated(null); setCopied(false); }}>Done</Button>
            </div>
          </div>
        )}
      </Card>

      {pending.length > 0 && (
        <Card className="p-5">
          <h2 className="font-bold text-gray-800 mb-3">Staff requests waiting for approval</h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {pending.map((u) => <RequestCard key={u.id} user={u} onDone={done} onError={setError} />)}
          </div>
        </Card>
      )}

      <Card className="p-5">
        <div className="flex flex-wrap items-end gap-2 mb-3">
          <h2 className="font-bold text-gray-800 mr-auto">All accounts</h2>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email, phone…" className={`${inputClass} w-60`} />
          <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className={`${inputClass} w-36`}>
            <option value="all">All roles</option>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <label className="flex items-center gap-1 text-xs font-semibold text-gray-600">
            <input type="checkbox" checked={pendingOnly} onChange={(e) => setPendingOnly(e.target.checked)} /> Requests only
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wide text-gray-500">
              <tr><th className="p-2">User</th><th>Role</th><th>Station (AOR)</th><th>Requested</th><th>State</th><th>Joined</th><th>Manage</th></tr>
            </thead>
            <tbody>
              {visible.map((u) => <UserRow key={u.id} user={u} onDone={done} onError={setError} self={u.id === me.id} />)}
            </tbody>
          </table>
          {visible.length === 0 && <Empty>{loading ? 'Loading accounts…' : 'No accounts match.'}</Empty>}
        </div>
      </Card>
    </main>
  );
}

function RequestCard({ user, onDone, onError }: { user: AdminUser; onDone: (m: string) => Promise<void>; onError: (m: string) => void }) {
  const [role, setRole] = useState(user.requested_role ?? 'firefighter');
  const [busy, setBusy] = useState(false);

  const approve = async () => {
    setBusy(true); onError('');
    try {
      await rpc('approve_user', { target: user.id, new_role: role });
      await onDone(`${user.full_name ?? user.email ?? 'User'} approved as ${role}.`);
    } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  };
  const reject = async () => {
    setBusy(true); onError('');
    try {
      await rpc('reject_role_request', { p_target: user.id });
      await onDone('Request rejected.');
    } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-gray-800 truncate">{user.full_name ?? 'No name'} <span className="font-normal text-xs text-gray-500">({user.email ?? 'no email'})</span></p>
        <p className="text-xs text-gray-600">Requests <span className="font-bold">{user.requested_role}</span> · joined {fmtDate(user.created_at)}</p>
      </div>
      <select value={role} onChange={(e) => setRole(e.target.value)} className="border rounded p-1 text-xs bg-white">
        {REQUESTABLE.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      <Button onClick={approve} disabled={busy}>Approve</Button>
      <Button variant="danger" onClick={reject} disabled={busy}>Reject</Button>
    </div>
  );
}

function UserRow({ user, onDone, onError, self }: { user: AdminUser; onDone: (m: string) => Promise<void>; onError: (m: string) => void; self: boolean }) {
  const [role, setRole] = useState(user.role);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setRole(user.role); }, [user.role]);

  const changeRole = async () => {
    setBusy(true); onError('');
    try {
      await rpc('approve_user', { target: user.id, new_role: role });
      await onDone(`Role updated to ${role}.`);
    } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  };
  const toggleActive = async () => {
    setBusy(true); onError('');
    try {
      await rpc('set_user_active', { p_target: user.id, p_active: !user.is_active });
      await onDone(user.is_active ? 'Account deactivated.' : 'Account reactivated.');
    } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <tr className={`border-t border-gray-100 ${user.is_active ? '' : 'opacity-60'}`}>
      <td className="p-2">
        <p className="font-semibold text-gray-800">{user.full_name ?? '—'}{self ? ' (you)' : ''}</p>
        <p className="text-[11px] text-gray-500">{user.email ?? '—'}{user.phone ? ` · ${user.phone}` : ''}</p>
      </td>
      <td><Badge status={user.role === 'admin' ? 'verified' : user.role === 'dispatcher' ? 'station_assigned' : user.role === 'firefighter' ? 'dispatched' : 'false_alarm'}>{user.role}</Badge></td>
      <td className="text-xs text-gray-600">{user.station_name ?? '—'}</td>
      <td className="text-xs text-gray-600">{user.requested_role ?? '-'}</td>
      <td className="text-xs">
        <span className={user.is_active ? 'text-emerald-600 font-semibold' : 'text-red-600 font-semibold'}>{user.is_active ? 'Active' : 'Inactive'}</span>
        {!user.is_verified && <span className="block text-amber-600">Unverified</span>}
      </td>
      <td className="text-xs text-gray-500 whitespace-nowrap">{fmtDate(user.created_at)}</td>
      <td>
        <div className="flex flex-wrap items-center gap-1">
          <select value={role} onChange={(e) => setRole(e.target.value)} className="border rounded p-1 text-xs bg-white" disabled={self && role !== 'admin'}>
            {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <Button variant="ghost" onClick={changeRole} disabled={busy || role === user.role}>Set role</Button>
          <Button variant={user.is_active ? 'danger' : 'secondary'} onClick={toggleActive} disabled={busy || self}>
            {user.is_active ? 'Deactivate' : 'Activate'}
          </Button>
        </div>
      </td>
    </tr>
  );
}
