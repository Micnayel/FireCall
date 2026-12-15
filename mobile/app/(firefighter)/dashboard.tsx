import { useCallback, useState } from 'react';
import { ScrollView, View, Text, Pressable, ActivityIndicator, RefreshControl, StyleSheet } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../../hooks/useAuth';
import { fetchMyStation, fetchAssignments, fetchUnread, markRead, ACTIVE, Assignment, MyStation } from '../../services/assignments';
import { colors } from '../../constants/theme';

const AVAIL: Record<string, { label: string; tone: string }> = {
  available: { label: 'Available', tone: colors.ok }, limited: { label: 'Limited', tone: colors.warn },
  unavailable: { label: 'Unavailable', tone: colors.red }, off_duty: { label: 'Off duty', tone: colors.grayMid },
};

export default function Dashboard() {
  const { profile, signOut } = useAuth();
  const router = useRouter();
  const [station, setStation] = useState<MyStation | null | undefined>(undefined);
  const [rows, setRows] = useState<Assignment[]>([]);
  const [notes, setNotes] = useState<{ title: string; body: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setErr(null);
      const [st, list, unread] = await Promise.all([fetchMyStation(), fetchAssignments(), fetchUnread()]);
      setStation(st); setRows(list); setNotes(unread);
    } catch (e) { setErr((e as Error).message); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const active = rows.filter(r => ACTIVE.includes(r.assignment_status));
  const pending = rows.filter(r => r.assignment_status === 'pending');
  const closed = rows.length - active.length;
  const avail = station?.status ? AVAIL[station.status] : null;

  return (
    <ScrollView style={s.page} contentContainerStyle={{ padding: 16, gap: 12 }}
      refreshControl={<RefreshControl refreshing={busy} tintColor={colors.red} onRefresh={async () => { setBusy(true); await load(); setBusy(false); }} />}>
      <View>
        <Text style={s.hi}>{profile?.full_name ?? 'Firefighter'}</Text>
        <Text style={s.sub}>Duty dashboard</Text>
      </View>

      {err && <Text style={s.err}>{err}</Text>}

      {station === undefined ? <ActivityIndicator color={colors.red} /> : station === null ? (
        <View style={s.warn}><Text style={s.warnT}>No station assigned</Text>
          <Text style={s.warnBody}>Ask a dispatcher to add you to a station crew. Until then no incidents will reach this device.</Text></View>
      ) : (
        <View style={s.card}>
          <View style={s.rowBetween}>
            <Text style={s.station}>{station.official_name}</Text>
            {avail && <Text style={[s.pill, { backgroundColor: avail.tone }]}>{avail.label}</Text>}
          </View>
          <Text style={s.muted}>{station.address}</Text>
          <View style={s.statRow}>
            <View style={s.stat}><Text style={s.statN}>{station.trucks_available ?? 0}</Text><Text style={s.statL}>Trucks</Text></View>
            <View style={s.stat}><Text style={s.statN}>{station.personnel_available ?? 0}</Text><Text style={s.statL}>Crew</Text></View>
            <View style={s.stat}><Text style={s.statN}>{pending.length}</Text><Text style={s.statL}>Awaiting</Text></View>
            <View style={s.stat}><Text style={s.statN}>{active.length}</Text><Text style={s.statL}>Active</Text></View>
          </View>
          <Text style={s.tiny}>Availability is set by the dispatcher.</Text>
        </View>
      )}

      <View style={s.btnRow}>
        <Pressable style={[s.btn, s.primary]} onPress={() => router.push('/incidents')}>
          <Text style={s.primaryT}>MY INCIDENTS{active.length ? ` (${active.length})` : ''}</Text>
        </Pressable>
        <Pressable style={s.btn} onPress={() => router.push('/incidents')}>
          <Text style={s.btnT}>ALL INCIDENTS ({rows.length})</Text>
        </Pressable>
      </View>

      <View style={s.card}>
        <View style={s.rowBetween}>
          <Text style={s.cardTitle}>Alerts</Text>
          {notes.length > 0 && <Pressable onPress={async () => { await markRead(); setNotes([]); }}><Text style={s.link}>Mark all read</Text></Pressable>}
        </View>
        {notes.length === 0 ? <Text style={s.muted}>No unread alerts.</Text> : notes.map((n, i) => (
          <View key={i} style={s.note}>
            <Text style={s.noteT}>{n.title}</Text><Text style={s.muted}>{n.body}</Text>
          </View>
        ))}
      </View>

      <Pressable onPress={signOut} style={{ paddingVertical: 12 }}><Text style={[s.link, { textAlign: 'center' }]}>Sign out</Text></Pressable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { backgroundColor: colors.grayLight },
  hi: { fontSize: 22, fontWeight: '900', color: colors.gray }, sub: { color: colors.grayMid },
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 6, elevation: 2, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  cardTitle: { fontWeight: '900', color: colors.gray, fontSize: 16 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  station: { fontSize: 17, fontWeight: '900', color: colors.gray, flex: 1 },
  muted: { color: colors.grayMid }, tiny: { color: colors.grayMid, fontSize: 12, marginTop: 4 },
  pill: { color: '#fff', fontWeight: '800', fontSize: 12, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  statRow: { flexDirection: 'row', marginTop: 8 },
  stat: { flex: 1, alignItems: 'center' }, statN: { fontSize: 22, fontWeight: '900', color: colors.gray }, statL: { fontSize: 11, color: colors.grayMid, textTransform: 'uppercase' },
  btnRow: { flexDirection: 'row', gap: 12 },
  btn: { flex: 1, backgroundColor: '#fff', borderWidth: 2, borderColor: colors.red, padding: 16, borderRadius: 14, alignItems: 'center' },
  primary: { backgroundColor: colors.red, borderColor: colors.red }, primaryT: { color: '#fff', fontWeight: '900' }, btnT: { color: colors.red, fontWeight: '900' },
  note: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, marginTop: 4 },
  noteT: { fontWeight: '700', color: colors.gray },
  link: { color: colors.red, fontWeight: '700' },
  warn: { backgroundColor: '#FFF3C4', padding: 16, borderRadius: 16, gap: 4 },
  warnT: { color: '#7A5A00', fontWeight: '900' }, warnBody: { color: '#7A5A00' },
  err: { backgroundColor: '#FDECEA', color: colors.redDark, padding: 12, borderRadius: 12 },
});
