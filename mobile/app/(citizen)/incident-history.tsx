import { View, Text, StyleSheet } from 'react-native';
import StatusStepper from '../../components/StatusStepper';
import { colors } from '../../constants/theme';
export default function IncidentHistory() {
  return (
    <View style={{ flex: 1, padding: 16, gap: 14, backgroundColor: colors.grayLight }}>
      <Text style={{ color: colors.grayMid }}>You have no reports yet. After you report a fire, its progress is shown here in real time.</Text>
      <View style={s.card}><Text style={s.t}>Tracking preview</Text><StatusStepper current={2} /></View>
      <Text style={{ color: colors.grayMid, fontSize: 12 }}>Responder locations are shown only if BFP authorizes the feature.</Text>
    </View>
  );
}
const s = StyleSheet.create({ card: { backgroundColor: '#fff', padding: 16, borderRadius: 16 }, t: { fontWeight: '800', color: colors.gray, marginBottom: 8 } });
