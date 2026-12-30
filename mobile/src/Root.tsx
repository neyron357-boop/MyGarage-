import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { createNativeBottomTabNavigator } from '@react-navigation/bottom-tabs/unstable';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import '../../app/src/i18n';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CHECKING } from './check/dbCheck';
import { boardShown, firstScreen, start } from './check/start';
import type { Screens } from './go';
import { Amount } from './screens/Amount';
import { Board } from './screens/Board';
import { Connect } from './screens/Connect';
import { More } from './screens/More';
import { Parts } from './screens/Parts';
import { Server } from './screens/Server';
import { Soon } from './screens/Soon';
import { useColors } from './ui/theme';

const Stack = createNativeStackNavigator<Screens>();
const Tab = createNativeBottomTabNavigator();

/** The sheet of iOS: as tall as what is in it, pulled down to close. */
const sheet: NativeStackNavigationOptions = { presentation: 'formSheet', sheetAllowedDetents: 'fitToContents', sheetGrabberVisible: true, headerShown: false };

function Tabs() {
  const { t } = useTranslation();
  const c = useColors();
  return (
    <Tab.Navigator screenOptions={{ headerShown: false, tabBarActiveTintColor: c.ink }}>
      <Tab.Screen name="Board" options={{ tabBarLabel: t('nav.board'), tabBarIcon: { type: 'sfSymbol', name: 'car.2' } }}>
        {() => <Board onShown={boardShown} />}
      </Tab.Screen>
      <Tab.Screen name="Money" options={{ tabBarLabel: t('nav.money'), tabBarIcon: { type: 'sfSymbol', name: 'banknote' } }}>
        {() => <Soon title={t('nav.money')} icon="banknote" />}
      </Tab.Screen>
      <Tab.Screen name="WhatsApp" options={{ tabBarLabel: t('nav.whatsapp'), tabBarIcon: { type: 'sfSymbol', name: 'message' } }}>
        {() => <Soon title={t('nav.whatsapp')} icon="message" />}
      </Tab.Screen>
      {/* The round button beside the bar: iOS 26 draws the tab of this role apart from the others. */}
      <Tab.Screen name="Camera" options={{ tabBarRole: 'search', tabBarLabel: t('nav.newOrder'), tabBarIcon: { type: 'sfSymbol', name: 'camera' } }}>
        {() => <Soon title={t('nav.newOrder')} icon="camera" />}
      </Tab.Screen>
    </Tab.Navigator>
  );
}

export function Root() {
  const { t } = useTranslation();
  const c = useColors();
  const [state, setState] = useState<'wait' | 'ready' | string>('wait');
  useEffect(() => {
    start().then(setState, (e) => setState(String(e?.stack ?? e)));
  }, []);
  if (state !== 'ready')
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: c.canvas }}>
        {CHECKING ? <Text style={{ color: c.label2, fontSize: 13 }}>{state}</Text> : null}
      </View>
    );
  const base = c.dark ? DarkTheme : DefaultTheme;
  const first = firstScreen();
  // (its colour under the home bar too: iOS's own is black in the dark)
  const ownSheet = { ...sheet, contentStyle: { backgroundColor: c.group } };
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <NavigationContainer
        theme={{ ...base, colors: { ...base.colors, primary: c.ink, background: c.canvas, card: c.canvas, text: c.label, border: c.separator } }}
        initialState={first ? { routes: [{ name: 'Tabs' }, ...first.map((name) => ({ name }))] } : undefined}
      >
        <Stack.Navigator screenOptions={{ headerTintColor: c.ink, headerBackButtonDisplayMode: 'minimal' }}>
          <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
          <Stack.Screen name="More" component={More} options={{ title: t('nav.more') }} />
          <Stack.Screen name="Parts" component={Parts} options={{ title: 'UI' }} />
          <Stack.Screen name="Server" component={Server} options={{ title: t('sync.title') }} />
          <Stack.Screen name="Connect" component={Connect} options={ownSheet} />
          <Stack.Screen name="Amount" component={Amount} options={ownSheet} />
        </Stack.Navigator>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
