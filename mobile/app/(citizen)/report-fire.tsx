import { useEffect, useState } from 'react';
import { ScrollView, View, Text, TextInput, Pressable, Image, ActivityIndicator, Alert, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../services/supabase';
import { submitIncident, Photo } from '../../services/incidents';
import Chips from '../../components/Chips';
import LocationPicker from '../../components/LocationPicker';
import { colors } from '../../constants/theme';

const TYPES = ['House / Residential', 'Building', 'Vehicle', 'Grass / Forest', 'Electrical', 'Other'];
const MAX_PHOTO = 5 * 1024 * 1024;
const Label = ({ t }: { t: string }) => <Text style={s.label}>{t}</Text>;

export default function ReportFire() {
  const router = useRouter();
  const [f, setF] = useState({ name: '', phone: '', type: '', description: '', address: '', barangay: '' });
  const [provinces, setProvinces] = useState<{ id: number; name: string }[]>([]);
  const [cities, setCities] = useState<{ id: number; name: string; province_id: number }[]>([]);
  const [provId, setProvId] = useState<number | null>(null); const [cityId, setCityId] = useState<number | null>(null);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null); const [gps, setGps] = useState<'idle' | 'busy' | 'denied'>('idle');
  const [photo, setPhoto] = useState<Photo | null>(null); const [busy, setBusy] = useState(false); const [bad, setBad] = useState<string[]>([]);

  useEffect(() => {
    supabase.from('provinces').select('id,name').order('name').then(r => setProvinces(r.data ?? []));
    supabase.from('cities_municipalities').select('id,name,province_id').order('name').then(r => setCities(r.data ?? []));
    supabase.auth.getUser().then(async ({ data }) => { // prefill reporter details for signed-in users
      if (!data.user) return; const { data: u } = await supabase.from('users').select('full_name,phone').eq('id', data.user.id).single();
      if (u) setF(p => ({ ...p, name: p.name || u.full_name || '', phone: p.phone || u.phone || '' }));
    });
    useGps();
  }, []);
  async function useGps() {
    setGps('busy');
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return setGps('denied');
    const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    setPin({ lat: coords.latitude, lng: coords.longitude }); setGps('idle');
  }
  const pick = async (camera: boolean) => {
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert('Permission needed', 'Allow access to attach a photo, or submit without one.');
    const r = await (camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync)({ mediaTypes: ['images'], quality: 0.6 });
    const a = r.assets?.[0]; if (!a) return;
    if (a.fileSize && a.fileSize > MAX_PHOTO) return Alert.alert('Photo too large', 'Please choose a photo under 5 MB.');
    setPhoto({ uri: a.uri, mimeType: a.mimeType, fileSize: a.fileSize });
  };
  const submit = async () => {
    const e: string[] = [];
    if (f.name.trim().length < 2) e.push('name'); if (!/^(\+63|0)\d{9,10}$/.test(f.phone.replace(/[\s-]/g, ''))) e.push('phone');
    if (!f.type) e.push('type'); if (f.description.trim().length < 5) e.push('description'); if (f.address.trim().length < 3) e.push('address');
    if (!provId) e.push('province'); if (!cityId) e.push('city'); if (!f.barangay.trim()) e.push('barangay'); if (!pin) e.push('pin');
    setBad(e); if (e.length) return Alert.alert('Please complete the highlighted fields');
    setBusy(true);
    try {
      const r = await submitIncident({ ...f, provinceId: provId!, cityId: cityId!, lat: pin!.lat, lng: pin!.lng }, photo);
      router.replace({ pathname: '/report-confirmation', params: { ref: r.reference_no, photoOk: r.photoOk ? '1' : '0' } });
    } catch (x: any) { Alert.alert('Could not submit', x.message); } finally { setBusy(false); }
  };
  const inp = (k: keyof typeof f, ph: string, extra: object = {}) => (
    <TextInput placeholder={ph} value={f[k]} onChangeText={v => setF({ ...f, [k]: v })} style={[s.input, bad.includes(k) && s.err, extra]} {...(k === 'phone' ? { keyboardType: 'phone-pad' as const } : {})} />);
  return (
    <ScrollView style={{ backgroundColor: colors.grayLight }} contentContainerStyle={{ padding: 16, gap: 10 }} keyboardShouldPersistTaps="handled">
      <Text style={s.note}>Is anyone in danger? Call the emergency line first, then submit this report.</Text>
      <Label t="Your details *" />{inp('name', 'Reporter name')}{inp('phone', 'Contact number (09XXXXXXXXX)')}
      <Text style={s.hint}>Dispatchers may call this number for updates. Fields marked * are required.</Text>
      <Label t="Incident type *" /><Chips items={TYPES.map(t => ({ key: t, label: t }))} value={f.type || null} onChange={t => setF({ ...f, type: t })} />
      {bad.includes('type') && <Text style={s.errT}>Choose an incident type.</Text>}
      {inp('description', 'Describe the fire (what is burning, size, people trapped?)', { minHeight: 80, textAlignVertical: 'top' })}
      <Label t="Location *" />{inp('address', 'Incident address / landmark')}
      <Chips items={provinces.map(p => ({ key: p.id, label: p.name }))} value={provId} onChange={id => { setProvId(id); setCityId(null); }} />
      {provId && <Chips items={cities.filter(c => c.province_id === provId).map(c => ({ key: c.id, label: c.name }))} value={cityId} onChange={id => setCityId(id)} />}
      {(bad.includes('province') || bad.includes('city')) && <Text style={s.errT}>Select province and city/municipality.</Text>}
      {inp('barangay', 'Barangay')}
      {gps === 'denied' && <Text style={s.warn}>Location permission is off. Tap the map to place the pin on the incident.</Text>}
      <LocationPicker value={pin} onChange={setPin} />
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <Pressable onPress={useGps} style={s.small}><Text style={s.smallT}>{gps === 'busy' ? 'Locating…' : 'USE MY GPS'}</Text></Pressable>
        <Text style={[{ flex: 1, color: colors.grayMid }, bad.includes('pin') && s.errT]}>{pin ? `Pin: ${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}. Drag to adjust.` : 'Tap the map to drop the incident pin.'}</Text>
      </View>
      <Label t="Photo (optional)" />
      {photo ? (<View style={{ gap: 8 }}><Image source={{ uri: photo.uri }} style={{ height: 160, borderRadius: 12 }} /><Pressable onPress={() => setPhoto(null)}><Text style={{ color: colors.red }}>Remove photo</Text></Pressable></View>)
        : (<View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable onPress={() => pick(true)} accessibilityRole="button" style={[s.small, s.photoBtn]}><Ionicons name="camera" size={18} color={colors.red} /><Text style={s.smallT}>TAKE PHOTO</Text></Pressable>
            <Pressable onPress={() => pick(false)} accessibilityRole="button" style={[s.small, s.photoBtn]}><Ionicons name="images" size={18} color={colors.red} /><Text style={s.smallT}>CHOOSE PHOTO</Text></Pressable>
          </View>)}
      <Pressable onPress={submit} disabled={busy} accessibilityRole="button" style={[s.btn, busy && { opacity: 0.6 }]}>
        {busy ? <ActivityIndicator color="#fff" /> : (<><Text style={s.btnT}>SUBMIT REPORT</Text><Text style={s.btnSub}>Dispatchers are alerted immediately</Text></>)}
      </Pressable>
      <Text style={s.fine}>False reports can delay help for real emergencies and may be penalized.</Text>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  note: { backgroundColor: '#fff', padding: 12, borderRadius: 12, color: colors.red, fontWeight: '700' }, label: { fontWeight: '800', color: colors.gray, marginTop: 8 },
  input: { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border }, err: { borderColor: colors.red }, errT: { color: colors.red },
  warn: { backgroundColor: '#FFF3C4', color: '#7A5A00', padding: 12, borderRadius: 12 },
  small: { borderWidth: 2, borderColor: colors.red, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 14 }, smallT: { color: colors.red, fontWeight: '900' },
  photoBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14 },
  hint: { color: colors.grayMid, fontSize: 12, marginTop: -4 },
  btn: { backgroundColor: colors.red, padding: 18, borderRadius: 14, alignItems: 'center', marginTop: 8 }, btnT: { color: '#fff', fontWeight: '900', fontSize: 16 }, btnSub: { color: '#FFE0E0', fontSize: 12, marginTop: 2 }, fine: { color: colors.grayMid, fontSize: 12 },
});
