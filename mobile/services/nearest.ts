import { supabase } from './supabase';
export type Ranked = { id: string; name: string; city: string; phone: string | null; lat: number; lng: number; status: 'available' | 'limited' | 'unavailable' | 'off_duty';
  trucks: number; eligible: boolean; road_km: number | null; eta_min: number | null; straight_km: number };
export type RankResult = { stations: Ranked[]; road_based: boolean; recommended_id: string | null; note: string | null };
export async function rankStations(lat: number, lng: number): Promise<RankResult> {
  const { data, error } = await supabase.functions.invoke('rank-stations', { body: { lat, lng } });
  if (error) throw error;
  return data as RankResult;
}
