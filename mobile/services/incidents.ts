import { supabase } from './supabase';
export type IncidentInput = { name: string; phone: string; type: string; description: string; address: string; provinceId: number; cityId: number; barangay: string; lat: number; lng: number };
export type Photo = { uri: string; mimeType?: string | null; fileSize?: number | null };
const MIME: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export async function submitIncident(i: IncidentInput, photo?: Photo | null) {
  const uid = (await supabase.auth.getSession()).data.session?.user.id;
  if (!uid) throw new Error('Not signed in. Please restart the app.');
  const { data, error } = await supabase.from('fire_incidents').insert({
    reporter_id: uid, reporter_name: i.name.trim(), reporter_phone: i.phone.replace(/[\s-]/g, ''), incident_type: i.type, description: i.description.trim(),
    address: i.address.trim(), province_id: i.provinceId, city_municipality_id: i.cityId, barangay_text: i.barangay.trim(),
    location: `SRID=4326;POINT(${i.lng} ${i.lat})`,
  }).select('id,reference_no').single();
  if (error) throw new Error(error.message.includes('Too many') ? error.message : error.message || 'Could not submit the report.');

  let photoOk = !photo;
  if (photo) {
    try {
      const mime = photo.mimeType && MIME[photo.mimeType] ? photo.mimeType : 'image/jpeg';
      const path = `${uid}/${data.id}.${MIME[mime]}`;
      const body = await (await fetch(photo.uri)).arrayBuffer();
      const up = await supabase.storage.from('incident-photos').upload(path, body, { contentType: mime });
      if (!up.error) photoOk = !(await supabase.from('incident_attachments').insert({ incident_id: data.id, storage_path: path, mime_type: mime, uploaded_by: uid })).error;
    } catch { photoOk = false; }
  }
  return { id: data.id as string, reference_no: data.reference_no as string, photoOk };
}
