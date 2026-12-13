import { Text } from 'react-native';
import { useRouter } from 'expo-router';
import { Btn, Screen } from '../../components/AuthForm';
import { colors } from '../../constants/theme';
export default function Pending() {
  const router = useRouter();
  return (<Screen>
    <Text style={{ fontSize: 24, fontWeight: '900', color: colors.gray }}>Verification pending</Text>
    <Text style={{ color: colors.grayMid, lineHeight: 22 }}>Your BFP personnel request was sent to an administrator. Until it is approved you can use FireCall as a citizen. Firefighter and dispatcher features stay locked.</Text>
    <Btn label="CONTINUE" onPress={() => router.replace('/')} /></Screen>);
}
