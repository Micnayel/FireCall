import { useEffect, useState } from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../constants/theme';
import { fetchUnreadCount } from '../../services/notifications';
const icon = (n: keyof typeof Ionicons.glyphMap) => ({ color, size }: { color: string; size: number }) => <Ionicons name={n} color={color} size={size} />;
export default function CitizenTabs() {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const cm = () => fetchUnreadCount().then(setUnread).catch(() => undefined);
    cm();
    const t = setInterval(cm, 30000);
    return () => clearInterval(t);
  }, []);
  return (
    <Tabs screenOptions={{ tabBarActiveTintColor: colors.red, tabBarInactiveTintColor: colors.grayMid, headerStyle: { backgroundColor: colors.gray }, headerTintColor: '#fff' }}>
      <Tabs.Screen name="index" options={{ title: 'FireCall', tabBarLabel: 'Home', tabBarIcon: icon('home') }} />
      <Tabs.Screen name="stations" options={{ title: 'Fire Stations', tabBarIcon: icon('business') }} />
      <Tabs.Screen name="nearest-station" options={{ title: 'Nearest Station', tabBarLabel: 'Nearest', tabBarIcon: icon('locate') }} />
      <Tabs.Screen name="report-fire" options={{ title: 'Report Fire', tabBarLabel: 'Report', tabBarIcon: icon('flame') }} />
      <Tabs.Screen name="incident-history" options={{ title: 'My Reports', tabBarLabel: 'History', tabBarIcon: icon('time') }} />
      <Tabs.Screen name="notifications" options={{ title: 'Notifications', tabBarLabel: 'Alerts', tabBarIcon: icon('notifications'), tabBarBadge: unread > 0 ? unread : undefined }} />
          <Tabs.Screen name="report-confirmation" options={{ href: null, title: 'Report Sent' }} />
      <Tabs.Screen name="station/[id]" options={{ href: null }} />
    </Tabs>
  );
}
