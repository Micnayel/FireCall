import { useEffect, useState } from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../constants/theme';
import { fetchUnreadCount } from '../../services/notifications';
const icon = (n: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: string; size: number }) => <Ionicons name={n} color={color} size={size} />;
export default function FirefighterTabs() {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const cm = () => fetchUnreadCount().then(setUnread).catch(() => undefined);
    cm();
    const t = setInterval(cm, 30000);
    return () => clearInterval(t);
  }, []);
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: colors.red, tabBarInactiveTintColor: colors.grayMid, headerStyle: { backgroundColor: colors.gray }, headerTintColor: '#fff' }}>
      <Tabs.Screen name="dashboard" options={{ title: 'Firefighter', tabBarLabel: 'Dashboard', tabBarIcon: icon('shield-half') }} />
      <Tabs.Screen name="incidents" options={{ title: 'My Incidents', tabBarLabel: 'Incidents', tabBarIcon: icon('flame') }} />
      <Tabs.Screen name="incident-details" options={{ href: null, title: 'Incident' }} />
      <Tabs.Screen name="notifications" options={{ title: 'Notifications', tabBarLabel: 'Alerts', tabBarIcon: icon('notifications'), tabBarBadge: unread > 0 ? unread : undefined }} />
      <Tabs.Screen name="routing-assistance" options={{ href: null, title: 'Routing' }} />
    </Tabs>
  );
}
