import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback } from 'react';

/** The screens over the tabs. */
export type Screens = { Tabs: undefined; More: undefined; Parts: undefined; Amount: undefined; Server: undefined; Connect: undefined };

export function useGo() {
  const nav = useNavigation<NativeStackNavigationProp<Screens>>();
  return useCallback((to: Exclude<keyof Screens, 'Tabs'>) => nav.navigate(to), [nav]);
}
