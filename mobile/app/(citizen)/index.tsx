import { ScrollView, View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import EmergencyButton from '../../components/EmergencyButton';
import ActionTile from '../../components/ActionTile';
import AccountBar from '../../components/AccountBar';
import { colors } from '../../constants/theme';
export default function Home() {
  return (
    <ScrollView style={{ backgroundColor: colors.grayLight }} contentContainerStyle={{ padding: 16, gap: 16 }}>
      <View style={s.brand}><Ionicons name="flame" size={28} color={colors.red} /><Text style={s.logo}>Fire<Text style={{ color: colors.red }}>Call</Text></Text></View>
      <AccountBar />
      <View style={s.loc}><Ionicons name="location" size={18} color={colors.red} /><Text style={{ color: colors.grayMid }}>Location not detected yet. Enable it in Nearest Station.</Text></View>
      <EmergencyButton />
      <View style={s.grid}>
        <ActionTile icon="flame" label="Report Fire" href="/report-fire" />
        <ActionTile icon="locate" label="Find Nearest Station" href="/nearest-station" />
        <ActionTile icon="business" label="Station Directory" href="/stations" />
        <ActionTile icon="time" label="My Reports" href="/incident-history" />
      </View>
      <View style={s.info}>
        <Text style={s.infoTitle}>If there is a fire</Text>
        <Text style={s.infoText}>1. Get everyone out and stay out.{'\n'}2. Call for help once you are safe.{'\n'}3. Do not use elevators.{'\n'}4. Stay low under smoke.</Text>
      </View>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 }, logo: { fontSize: 26, fontWeight: '900', color: colors.gray },
  loc: { flexDirection: 'row', gap: 6, alignItems: 'center' }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  info: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderLeftWidth: 5, borderLeftColor: colors.red },
  infoTitle: { fontWeight: '800', color: colors.gray, marginBottom: 6 }, infoText: { color: colors.grayMid, lineHeight: 22 },
});
