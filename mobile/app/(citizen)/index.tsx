import { ScrollView, View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import EmergencyButton from '../../components/EmergencyButton';
import ActionTile from '../../components/ActionTile';
import AccountBar from '../../components/AccountBar';
import { useUserLocation } from '../../hooks/useUserLocation';
import { colors } from '../../constants/theme';

const TIPS = [
  'Get everyone out — and stay out.',
  'Call for help once you are safe.',
  'Never use elevators during a fire.',
  'Stay low under the smoke.',
];

export default function Home() {
  const router = useRouter();
  const me = useUserLocation();
  return (
    <ScrollView style={{ backgroundColor: colors.grayLight }} contentContainerStyle={{ padding: 16, gap: 16 }}>
      <View style={s.brand}><Ionicons name="flame" size={28} color={colors.red} /><Text style={s.logo}>Fire<Text style={{ color: colors.red }}>Call</Text></Text></View>
      <AccountBar />
      {me ? (
        <View style={s.loc}>
          <Ionicons name="location" size={18} color={colors.ok} />
          <Text style={{ color: colors.grayMid }}>Location detected ({me.lat.toFixed(4)}, {me.lng.toFixed(4)})</Text>
        </View>
      ) : (
        <Pressable accessibilityRole="button" onPress={() => router.push('/nearest-station')} style={s.loc}>
          <Ionicons name="location-outline" size={18} color={colors.red} />
          <Text style={{ color: colors.red, fontWeight: '700' }}>Location off — tap to enable for nearest-station results</Text>
        </Pressable>
      )}
      <EmergencyButton />
      <View style={s.grid}>
        <ActionTile icon="flame" label="Report Fire" href="/report-fire" />
        <ActionTile icon="locate" label="Find Nearest Station" href="/nearest-station" />
        <ActionTile icon="business" label="Station Directory" href="/stations" />
        <ActionTile icon="time" label="My Reports" href="/incident-history" />
        <ActionTile icon="notifications" label="Alerts & Updates" href="/notifications" />
      </View>
      <View style={s.info}>
        <Text style={s.infoTitle}>If there is a fire</Text>
        {TIPS.map((t, i) => (
          <View key={t} style={s.tipRow}>
            <View style={s.tipN}><Text style={s.tipNT}>{i + 1}</Text></View>
            <Text style={s.infoText}>{t}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 }, logo: { fontSize: 26, fontWeight: '900', color: colors.gray },
  loc: { flexDirection: 'row', gap: 6, alignItems: 'center', minHeight: 24 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  info: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderLeftWidth: 5, borderLeftColor: colors.red, elevation: 2 },
  infoTitle: { fontWeight: '800', color: colors.gray, marginBottom: 8, fontSize: 16 },
  tipRow: { flexDirection: 'row', gap: 10, alignItems: 'center', marginBottom: 8 },
  tipN: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.red, alignItems: 'center', justifyContent: 'center' },
  tipNT: { color: '#fff', fontWeight: '900', fontSize: 12 },
  infoText: { color: colors.grayMid, lineHeight: 20, flex: 1 },
});
