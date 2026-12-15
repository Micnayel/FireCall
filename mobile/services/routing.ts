import { supabase } from './supabase';
import type { Assignment } from './assignments';

export type RouteOption = { index: number; eta_min: number; km: number; polyline: string | null; label: string };
export type RouteResult = {
  road_based: boolean; routes: RouteOption[];
  destination: { lat: number; lng: number } | null; origin: { lat: number; lng: number } | null;
  straight_km: number | null; note: string | null;
};

/** Ask the route-to-incident edge function for traffic-aware routes. Throws if it is not deployed. */
export async function fetchRoute(assignment: Assignment, origin?: { lat: number; lng: number }): Promise<RouteResult> {
  const { data, error } = await supabase.functions.invoke('route-to-incident', {
    body: { assignment_id: assignment.assignment_id, ...(origin ?? {}) },
  });
  if (error) throw new Error(error.message || 'Routing service unavailable.');
  if (data?.error) throw new Error(data.error);
  return data as RouteResult;
}

/** Decodes a Google encoded polyline into map coordinates. */
export function decodePolyline(encoded: string): { latitude: number; longitude: number }[] {
  const points: { latitude: number; longitude: number }[] = [];
  let index = 0, lat = 0, lng = 0;
  while (index < encoded.length) {
    let result = 0, shift = 0, b: number;
    do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    result = 0; shift = 0;
    do { b = encoded.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    points.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return points;
}
