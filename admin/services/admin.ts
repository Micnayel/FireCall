import { supabaseBrowser } from '@/services/supabase';

export type IncidentStatus =
  | 'received' | 'verified' | 'station_assigned' | 'dispatched'
  | 'on_scene' | 'resolved' | 'false_alarm' | 'cancelled';
export type AssignmentStatus = 'pending' | 'accepted' | 'declined' | 'en_route' | 'on_scene' | 'completed';
export type AvailabilityStatus = 'available' | 'limited' | 'unavailable' | 'off_duty';

export type AdminIncident = {
  id: string;
  reference_no: string;
  reporter_name: string;
  reporter_phone: string;
  incident_type: string;
  description: string;
  address: string;
  barangay_text: string | null;
  province: string | null;
  city: string | null;
  status: IncidentStatus;
  created_at: string;
  resolved_at: string | null;
  lat: number | null;
  lng: number | null;
  assigned_station_id: string | null;
  assigned_station: string | null;
  verified_by: string | null;
  active_assignment_id: string | null;
  active_station_id: string | null;
  active_station: string | null;
  active_assignment_status: AssignmentStatus | null;
  assignment_count: number;
};

export type AdminStation = {
  id: string;
  official_name: string;
  city: string;
  province: string;
  address: string;
  phone: string | null;
  lat: number | null;
  lng: number | null;
  is_active: boolean;
  is_verified: boolean;
  status: AvailabilityStatus;
  trucks_available: number;
  personnel_available: number;
  availability_updated_at: string | null;
  crew_on_duty: number;
  active_assignments: number;
  city_id: number;
  crew_accounts: number;
};

export type AdminUser = {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  role_id: number;
  role: string;
  is_verified: boolean;
  is_active: boolean;
  requested_role: string | null;
  created_at: string;
  station_name: string | null;
};

export type LabelCount = { label: string; count: number };

export type DashboardData = {
  incidents_total: number;
  incidents_active: number;
  pending_verification: number;
  reported_today: number;
  resolved_today: number;
  stations_total: number;
  stations_available: number;
  trucks_available: number;
  crew_available: number;
  active_assignments: number;
  pending_users: number;
  by_status: Record<string, number>;
  recent: {
    id: string; reference_no: string; incident_type: string; address: string;
    city: string | null; status: IncidentStatus; created_at: string;
    active_station: string | null;
  }[];
  avg_response_minutes: number | null;
};

export type ReportData = {
  from: string;
  to: string;
  total: number;
  resolved: number;
  false_alarm: number;
  cancelled: number;
  active: number;
  by_status: Record<string, number>;
  by_type: LabelCount[];
  by_city: LabelCount[];
  by_station: LabelCount[];
  daily: { day: string; count: number }[];
  avg_response_minutes: number | null;
};

/** Calls a Phase 9 RPC and unwraps Supabase's error shape. */
export async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabaseBrowser().rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function fmtDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function timeAgo(value: string | null | undefined): string {
  if (!value) return '—';
  const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}

export function statusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Local ISO bounds for a [from, to) range; `to` is exclusive in the DB functions. */
export function rangeIso(days: number, end = new Date()): { from: string; to: string } {
  const start = new Date(end);
  start.setDate(start.getDate() - days);
  start.setHours(0, 0, 0, 0);
  const finish = new Date(end);
  finish.setHours(24, 0, 0, 0);
  return { from: start.toISOString(), to: finish.toISOString() };
}
