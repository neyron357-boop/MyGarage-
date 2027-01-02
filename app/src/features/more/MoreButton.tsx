import { ActionIcon, Menu } from '@mantine/core';
import { IconArchive, IconBattery2, IconCalendarCheck, IconChecklist, IconFolder, IconListNumbers, IconMenu2, IconPackage, IconSettings, IconStethoscope, IconTruck, IconUsers, type Icon } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { nowIso } from '../../domain/dates';
import { MORE_TO, type MoreKey } from '../../domain/moreMenu';
import { todoCounts } from '../../domain/todos';
import { carsToTell } from '../../services/regularService';
import { openTodos } from '../../services/todos';
import { warrantiesToSee } from '../../services/warranties';
import { haptic } from '../../ui/haptics';
import { useHistoryLayer } from '../../ui/historyLayer';
import { feature } from '../../product';
import { recentSections } from '../../ui/recentSections';
import { useStack } from '../../ui/stack';
import { queueCount } from '../board/boardFresh';

/*
 * «Меню вместо экрана» (v1.156, the owner's choice №31, option 5; v1.108–v1.155 it opened a screen, «Ещё»): the last button of the bar on
 * each of the tab bar's own screens opens the sections over the screen, as the board's title opens its lists (BoardLists.tsx). «Недавно» —
 * the two opened last; under it every section, always in its own place, with how many wait in it. What is set up once — the garage, this
 * device — is in «Настройки». A phone's: a PC has the sections in its side menu.
 */
const LOOK: Record<MoreKey, { icon: Icon; label: string }> = {
  todo: { icon: IconChecklist, label: 'todo.all' },
  queue: { icon: IconListNumbers, label: 'more.queue' },
  archive: { icon: IconArchive, label: 'more.archive' },
  customers: { icon: IconUsers, label: 'nav.customers' },
  service: { icon: IconCalendarCheck, label: 'more.service' },
  warranties: { icon: IconBattery2, label: 'warranty.title' },
  docs: { icon: IconFolder, label: 'more.docs' },
  diagnostics: { icon: IconStethoscope, label: 'scan.title' },
  parts: { icon: IconPackage, label: 'nav.parts' },
  suppliers: { icon: IconTruck, label: 'nav.suppliers' },
  settings: { icon: IconSettings, label: 'nav.settings' },
};
/** («Поставщики» — a tab inside «Запчасти»: only in «Недавно», when it was the one left open.) */
const GROUPS: MoreKey[][] = [['todo', 'queue', 'archive'], ['customers', 'service', 'warranties', 'docs', 'diagnostics', 'parts'], ['settings']];

/** The scanner's screen only where the build has it. */
const shown = (k: MoreKey) => k !== 'diagnostics' || feature('launchScanner');

type Counts = Partial<Record<MoreKey, number>>;
/** As read last: shown at once, until they are read again. */
let known: Counts = {};

/** How many wait in each — read when the menu opens; the cars' services last, once it has opened: every car's visits are read for them. */
function useCounts(): Counts {
  const [counts, setCounts] = useState(known);
  useEffect(() => {
    let on = true;
    const put = (c: Counts) => {
      known = { ...known, ...c };
      if (on) setCounts(known);
    };
    const quiet = () => undefined;
    void Promise.all([
      openTodos().then((list) => put({ todo: todoCounts(list, nowIso()).due }), quiet),
      queueCount().then((queue) => put({ queue }), quiet),
      warrantiesToSee().then((warranties) => put({ warranties }), quiet),
    ]);
    const later = window.setTimeout(() => void carsToTell().then((service) => put({ service }), quiet), 260);
    return () => {
      on = false;
      window.clearTimeout(later);
    };
  }, []);
  return counts;
}

/** The phone's «Назад» closes the menu, not the screen under it; another screen opened meanwhile (a notification tapped) — closed too. */
function BackCloses({ onBack }: { onBack: () => void }) {
  useHistoryLayer('mgMore', onBack);
  const under = useStack()?.previous;
  const first = useRef(under);
  useEffect(() => {
    if (under !== first.current) onBack();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [under]);
  return null;
}

function Sections({ onPick }: { onPick: (key: MoreKey) => void }) {
  const { t } = useTranslation();
  const counts = useCounts();
  const [recent] = useState(() => recentSections().slots.filter(shown));
  const row = (key: MoreKey, again?: boolean) => {
    const { icon: Sign, label } = LOOK[key];
    return (
      <Menu.Item
        key={key}
        className="more-row"
        leftSection={<Sign size={21} stroke={1.9} aria-hidden />}
        rightSection={counts[key] ? <span className="more-row-n tnum">{counts[key]}</span> : undefined}
        data-route={MORE_TO[key]}
        data-more-row={again ? undefined : key}
        data-more-recent={again ? key : undefined}
        onClick={() => onPick(key)}
      >
        {t(label)}
      </Menu.Item>
    );
  };
  return (
    <>
      {recent.length > 0 && (
        <div className="more-group">
          <Menu.Label>{t('more.recent')}</Menu.Label>
          {recent.map((k) => row(k, true))}
        </div>
      )}
      {GROUPS.map((g) => (
        <div key={g[0]} className="more-group">
          {g.filter(shown).map((k) => row(k))}
        </div>
      ))}
    </>
  );
}

export function MoreButton() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [opened, setOpened] = useState(false);
  // An old address of «Ещё» (MoreRoute.tsx).
  const [params, setParams] = useSearchParams();
  const asked = params.get('more') === '1';
  useEffect(() => {
    if (!asked) return;
    setParams((p) => (p.delete('more'), p), { replace: true });
    setOpened(true);
  }, [asked, setParams]);
  return (
    <Menu opened={opened} onChange={setOpened} position="bottom-end" offset={8} radius={24} withOverlay overlayProps={{ backgroundOpacity: 0.16, blur: 0 }} classNames={{ dropdown: 'more-menu' }}>
      <Menu.Target>
        <ActionIcon variant="default" size={40} radius="xl" aria-label={t('nav.more')} data-route="/more" data-more>
          <IconMenu2 size={21} stroke={2} aria-hidden />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {opened && <BackCloses onBack={() => setOpened(false)} />}
        <Sections onPick={(k) => (haptic('selection'), navigate(MORE_TO[k]))} />
      </Menu.Dropdown>
    </Menu>
  );
}
