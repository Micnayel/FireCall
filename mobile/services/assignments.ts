import { supabase } from './supabase';

export type AssignmentStatus = 'pending' | 'accepted' | 'declined' | 'en_route' | 'on_scene' | 'completed';
export type IncidentStatus = 'received' | 'verified' | 'station_assigned' | 'dispatched' | 'on_scene' | 'resolved' | 'false_alarm' | 'cancelled';

export type Assignment = {
  assignment_id: string; assignment_status: AssignmentStatus; assigned_at: string;
  incident_id: string; reference_no: string; incident_type: string; description: string; address: string;
  incident_status: IncidentStatus; reported_at: string;
  reporter_name: string; reporter_phone: string; lat: number | null; lng: number | null;
  station_id: string; station_name: string;
};
export type MyStation = {
  station_id: string; official_name: string; address: string;
  status: 'available' | 'limited' | 'unavailable' | 'off_duty' | null;
  trucks_available: number | null; personnel_available: number | null;
  lat: number | null; lng: number | null;
};
export type HistoryRow = { status: IncidentStatus; note: string | null; created_at: string };

export const ACTIVE: AssignmentStatus[] = ['pending', 'accepted', 'en_route', 'on_scene'];

const fail = (m: string) => new Error(m || 'Something went wrong.');

export async function fetchMyStation(): Promise<MyStation | null> {
  const { data, error } = await supabase.rpc('my_station');
  if (error) throw fail(error.message);
  return ((data as MyStation[]) ?? [])[0] ?? null;
}

export async function fetchAssignments(): Promise<Assignment[]> {
  const { data, error } = await supabase.rpc('my_assignments');
  if (error) throw fail(error.message);
  return (data as Assignment[]) ?? [];
}

/** Moves an assignment forward; the database syncs the incident status and logs the note. */
export async function respond(assignmentId: string, status: AssignmentStatus, note?: string) {
  const { error } = await supabase.rpc('respond_assignment', { p_assignment: assignmentId, p_status: status, p_note: note ?? null });
  if (error) throw fail(error.message);
}

export async function fetchHistory(incidentId: string): Promise<HistoryRow[]> {
  const { data } = await supabase.from('incident_status_history')
    .select('status,note,created_at').eq('incident_id', incidentId).order('created_at', { ascending: true });
  return (data as HistoryRow[]) ?? [];
}

export async function fetchUnread(): Promise<{ title: string; body: string; created_at: string }[]> {
  const { data } = await supabase.from('notifications')
    .select('title,body,created_at').eq('is_read', false).order('created_at', { ascending: false }).limit(5);
  return (data as any[]) ?? [];
}

export async function markRead() {
  await supabase.from('notifications').update({ is_read: true }).eq('is_read', false);
}

export async function locationSharingEnabled(): Promise<boolean> {
  const { data } = await supabase.from('app_settings').select('value').eq('key', 'share_responder_location').maybeSingle();
  return (data as { value?: unknown } | null)?.value === true;
}

export async function shareLocation(assignmentId: string, lat: number, lng: number) {
  const { error } = await supabase.rpc('set_responder_location', { p_assignment: assignmentId, p_lat: lat, p_lng: lng });
  if (error) throw fail(error.message);
}
