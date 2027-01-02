import { MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { HashRouter, Route, Routes, useLocation, type Location } from 'react-router-dom';
import { useStatusBarColor } from '../../ui/Appearance';
import { useBackClosesSheets } from '../../ui/backCloses';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { useEscapeClosesTopSheet } from '../../ui/escapeTop';
import { usePhone } from '../../ui/hooks';
import { useKeyboardHarmony } from '../../ui/keyboardHarmony';
import { PwaUpdater } from '../../ui/pwa';
import { useResolvedScheme } from '../../ui/scheme';
import { useSheetSwipe } from '../../ui/sheetSwipe';
import { PhoneStack, useViewportSync } from '../../ui/stack';
import { cssResolver, themeFor } from '../../ui/theme';
import { RefusedSaid } from '../account/SyncState';
import { MechanicAccount } from './MechanicAccount';
import { MechanicJob } from './MechanicJob';
import { MechanicJobs } from './MechanicJobs';
import './mechanic.css';

/*
 * A mechanic's device (services/sync/identity.ts): an app of its own, three screens — the cars here, a job (its lines, photos, notes, the
 * step of the work), his account. Not the garage's app with things hidden in it: every screen there is made of money, customers and
 * suppliers, and each new one would have to remember him. Here there is only what is put here; an address of the other app — the list.
 */
function Screens({ location }: { location: Location }) {
  return (
    <Routes location={location}>
      <Route path="/orders/:id" element={<MechanicJob />} />
      <Route path="/account" element={<MechanicAccount />} />
      <Route path="*" element={<MechanicJobs />} />
    </Routes>
  );
}

function PhoneScreens() {
  useViewportSync();
  useEffect(() => {
    document.documentElement.classList.add('phone-shell');
    return () => document.documentElement.classList.remove('phone-shell');
  }, []);
  const render = useCallback(
    (location: Location) => (
      <ErrorBoundary resetKey={location.pathname}>
        <Screens location={location} />
      </ErrorBoundary>
    ),
    [],
  );
  return (
    <div className="app-root">
      <PhoneStack render={render} />
    </div>
  );
}

function WideScreens() {
  const location = useLocation();
  return (
    <main className="mech-wide">
      <ErrorBoundary resetKey={location.pathname}>
        <Screens location={location} />
      </ErrorBoundary>
    </main>
  );
}

function Shell() {
  const phone = usePhone();
  useSheetSwipe(phone);
  useBackClosesSheets(phone);
  useKeyboardHarmony(phone);
  useEscapeClosesTopSheet();
  useStatusBarColor();
  return (
    <>
      {phone ? <PhoneScreens /> : <WideScreens />}
      <RefusedSaid />
      <PwaUpdater />
    </>
  );
}

export function MechanicApp() {
  const phone = usePhone();
  const { t, i18n } = useTranslation();
  const theme = useMemo(() => themeFor(t('common.close'), phone), [t, i18n.language, phone]);
  const scheme = useResolvedScheme();
  return (
    <MantineProvider theme={theme} cssVariablesResolver={cssResolver} defaultColorScheme="light" forceColorScheme={scheme}>
      <Notifications position="bottom-center" limit={1} autoClose={3500} transitionDuration={260} />
      <HashRouter>
        <Shell />
      </HashRouter>
    </MantineProvider>
  );
}
