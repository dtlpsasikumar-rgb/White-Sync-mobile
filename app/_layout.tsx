// Expo Router 58 carries its own React Navigation; the theme must come from it to reach its screens.
import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavigationProvider, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { useFonts } from 'expo-font';
import {
  Manrope_200ExtraLight,
  Manrope_300Light,
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';
import { setSessionExpiredHandler } from '@/utils/api';
import { signOut } from '@/utils/signOut';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { ThemeProvider, useTheme } from '@/context/ThemeContext';
import { NotificationsProvider } from '@/context/NotificationsContext';
import { Colors } from '@/constants/theme';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { NotificationPopup } from '@/components/NotificationPopup';
import { NotificationModal } from '@/components/NotificationModal';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// Must be imported at module scope so the background task is defined before
// the runtime tries to execute it (even when the app is not fully mounted).
import '../services/BackgroundNotificationHandler';
import { registerBackgroundNotificationTask } from '../services/BackgroundNotificationHandler';
import { notificationService } from '../services/NotificationService';
import { notifeeService } from '../services/NotifeeService';

// Set up channels and register background task as early as possible.
try { notificationService.setupChannels(); } catch (e) { console.warn('[Layout] notificationService.setupChannels failed:', e); }
try { notifeeService.setupChannels(); } catch (e) { console.warn('[Layout] notifeeService.setupChannels failed:', e); }
try { notifeeService.requestPermission(); } catch (e) { console.warn('[Layout] notifeeService.requestPermission failed:', e); }
try { registerBackgroundNotificationTask(); } catch (e) { console.warn('[Layout] registerBackgroundNotificationTask failed:', e); }

function RootLayoutContent() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  usePushNotifications();

  // Any request can find that ERPNext ended the session: clear this phone's copy and
  // go to login once, instead of each screen showing "Server error (401)".
  useEffect(() => {
    setSessionExpiredHandler(() => {
      signOut(false).finally(() => router.replace('/'));
    });
    return () => setSessionExpiredHandler(null);
  }, [router]);

  return (
    <NavigationProvider value={theme === 'dark' ? DarkTheme : DefaultTheme}>
      {/* Keeps every page's last items clear of the phone's bottom bar (the gap is the page background colour). */}
      <View style={{ flex: 1, paddingBottom: insets.bottom + 16, backgroundColor: Colors[theme].background }}>
        {/* Without an explicit contentStyle, the native stack's own screen
          * container defaults to white while a screen transitions/mounts —
          * briefly visible as a white flash on back navigation, especially
          * in dark mode. Matching it to the current theme's background stops
          * that flash from ever being a different color than the screen
          * underneath. */}
        <Stack screenOptions={{ headerShown: false, animation: 'fade_from_bottom', animationDuration: 280, animationTypeForReplace: 'push', contentStyle: { backgroundColor: Colors[theme].background } }} />
        <NotificationPopup />
        <NotificationModal />
      </View>
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
    </NavigationProvider>
  );
}

export default function RootLayout() {
  // Screens use Manrope everywhere, so wait for the bundled font files (fast, no network) before drawing.
  const [fontsLoaded] = useFonts({
    Manrope_200ExtraLight,
    Manrope_300Light,
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });
  if (!fontsLoaded) return null;

  return (
    <ThemeProvider>
      <NotificationsProvider>
        <RootLayoutContent />
      </NotificationsProvider>
    </ThemeProvider>
  );
}
