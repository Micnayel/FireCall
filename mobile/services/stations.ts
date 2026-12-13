import { supabase } from './supabase';
export type Station = {
  id: string; official_name: string; type: 'main' | 'substation'; address: string; is_active: boolean; is_verified: boolean;
  lat: number | null; lng: number | null; province_id: number; province: string; city_id: number; city: string; barangay: string | null; phone: string | null;
};
export async function fetchStations(): Promise<Station[]> {
  const { data, error } = await supabase.from('fire_stations_public').select('*').order('province').order('city');
  if (error) throw error;
  return data as Station[];
}
export async function fetchStation(id: string): Promise<Station | null> {
  const { data } = await supabase.from('fire_stations_public').select('*').eq('id', id).maybeSingle();
  return data as Station | null;
}
export const haversineKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (d: number) => (d * Math.PI) / 180, R = 6371;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
