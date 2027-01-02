import { Button, Modal, Stack, Text, TextInput } from '@mantine/core';
import { IconCheck, IconPlus } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { marketerAsks, marketerNow } from '../../domain/marketers';
import type { Customer, CustomerSource, Marketer } from '../../domain/types';
import { addMarketer, hideMarketer, jobsOfCustomer, loadMarketers, putMarketersBack, renameMarketer, setMarketer, setSource } from '../../services/marketers';
import { List, ListRow, PersonAvatar, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useScreenLiveQuery } from '../../ui/hooks';
import { useKeepTyped } from '../../ui/keepTyped';
import { useKeyboardOnOpen } from '../../ui/keyboard';
import { SheetFor } from '../../ui/lazy';

/*
 * «Кто привёл» (v1.172): whose a customer is, and from where he came — chips at the check-in and in a new customer's card, a sheet on a
 * customer already in the base. Nobody is ever put by itself: with no tap a customer is the garage's own («Гараж»).
 */

export const useMarketers = (): Marketer[] | undefined => useScreenLiveQuery(() => loadMarketers(), []);

/** «Соцсети» and «Повторный» — from before; shown on those who have them, not offered. */
const SOURCES: CustomerSource[] = ['instagram', 'tiktok', 'facebook', 'google_maps', 'referral', 'signage', 'other'];

export function SourceChips({ value, onChange, wrap }: { value?: CustomerSource; onChange: (v: CustomerSource | undefined) => void; wrap?: boolean }) {
  const { t } = useTranslation();
  const list = value && !SOURCES.includes(value) ? [value, ...SOURCES] : SOURCES;
  return (
    <div className={`chip-row ${wrap ? 'wrap' : 'fade-row'}`} data-own-swipe role="group" aria-label={t('customer.source')} data-source-chips>
      {list.map((s) => (
        <button key={s} type="button" className="chip" data-active={value === s} aria-pressed={value === s} onClick={() => (haptic('selection'), onChange(value === s ? undefined : s))} data-source={s}>
          {t(`source.${s}`)}
        </button>
      ))}
    </div>
  );
}

/** For a new customer: one tap on a name; once picked — the sources under it, if wanted. Nothing at all while the garage has no marketers. */
export function BroughtChips({ id, source, onChange }: { id?: string; source?: CustomerSource; onChange: (v: { id?: string; source?: CustomerSource }) => void }) {
  const { t } = useTranslation();
  const list = useMarketers()?.filter((m) => !m.hiddenAt || m.id === id);
  if (!list?.length) return null;
  return (
    <div data-brought>
      <div className="group-title" style={{ marginTop: 18 }}>{t('marketer.who')}</div>
      <div className="chip-row fade-row" data-own-swipe role="group" aria-label={t('marketer.who')}>
        {list.map((m) => (
          <button key={m.id} type="button" className="chip" data-active={m.id === id} aria-pressed={m.id === id} onClick={() => (haptic('selection'), onChange(m.id === id ? {} : { id: m.id, source }))} data-brought-by={m.id}>
            {m.name}
          </button>
        ))}
      </div>
      {id && (
        <div className="rise-enter" style={{ marginTop: 10 }}>
          <SourceChips value={source} onChange={(s) => onChange({ id, source: s })} />
        </div>
      )}
    </div>
  );
}

/** Whose a customer of the base is: «Гараж» and the names; changed while there are jobs — which of them go over is asked. */
export function MarketerSheet({ opened, onClose, customer }: { opened: boolean; onClose: () => void; customer: Customer }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const all = useMarketers();
  const now = marketerNow(customer);
  const [asked, setAsked] = useState<{ id?: string; name: string } | null>(null);
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    if (opened) setAsked(null);
  }, [opened]);
  const nameOf = (id?: string) => all?.find((m) => m.id === id)?.name ?? t('marketer.garage');
  // (the name goes along: one just added is not in this render's list yet)
  const put = (id: string | undefined, name: string, from: 'always' | 'new') =>
    run(async () => {
      const was = await setMarketer([customer.id], id, from);
      haptic('success');
      onClose();
      undoToast(`${t('marketer.who')}: ${name}`, t('common.undo'), () => void putMarketersBack(was));
    });
  const pick = (id: string | undefined, name: string) =>
    run(async () => {
      if (id === now) return onClose();
      if (marketerAsks(customer, await jobsOfCustomer(customer.id))) return setAsked({ id, name });
      await put(id, name, 'always');
    });
  const row = (id: string | undefined, name: string) => (
    <ListRow
      key={id ?? 'garage'}
      onClick={() => void pick(id, name)}
      left={<PersonAvatar name={id ? name : ''} company={!id} muted={!id} size={36} />}
      title={<span data-marketer-pick={id ?? 'garage'}>{name}</span>}
      right={now === id ? <IconCheck size={20} stroke={2.4} aria-label={t('marketer.now')} /> : undefined}
    />
  );
  return (
    <Modal opened={opened} onClose={onClose} title={asked ? asked.name : t('marketer.who')}>
      {asked ? (
        <Stack gap="sm" data-marketer-ask>
          <Text size="sm" c="dimmed">
            {t('marketer.was', { name: nameOf(now) })}
          </Text>
          <Button size="lg" fullWidth loading={busy} onClick={() => void put(asked.id, asked.name, 'new')} data-marketer-from="new">
            {t('marketer.fromNew')}
          </Button>
          <Button size="lg" fullWidth variant="default" loading={busy} onClick={() => void put(asked.id, asked.name, 'always')} data-marketer-from="always">
            {t('marketer.all')}
          </Button>
        </Stack>
      ) : (
        <Stack gap="md" data-marketer-sheet>
          <List>
            {row(undefined, t('marketer.garage'))}
            {(all ?? []).filter((m) => !m.hiddenAt || m.id === now).map((m) => row(m.id, m.name))}
          </List>
          <Button variant="subtle" leftSection={<IconPlus size={18} />} w="fit-content" onClick={() => setAdding(true)} data-marketer-add>
            {t('marketer.add')}
          </Button>
          <div>
            <div className="group-title">{t('customer.source')}</div>
            <SourceChips wrap value={customer.source} onChange={(s) => void run(() => setSource(customer.id, s))} />
          </div>
          <MarketerEdit opened={adding} onClose={() => setAdding(false)} onSaved={(m) => void pick(m.id, m.name)} />
        </Stack>
      )}
    </Modal>
  );
}

/** A marketer's name — a new one's or changed; taken off the list of those offered and put back. */
export function MarketerEdit({ opened, onClose, marketer, onSaved }: { opened: boolean; onClose: () => void; marketer?: Marketer; onSaved?: (m: Marketer) => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  // Its field takes the keyboard as it opens (ui/keyboard.ts, v1.40.5).
  useKeyboardOnOpen(opened);
  const [name, setName] = useState('');
  useEffect(() => {
    if (opened) setName(marketer?.name ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, marketer?.id]);
  const keep = useKeepTyped(opened && name.trim() !== (marketer?.name ?? ''), onClose);
  const save = () =>
    run(async () => {
      if (!name.trim()) return haptic('error');
      if (marketer) await renameMarketer(marketer.id, name);
      const saved = marketer ? { ...marketer, name: name.trim() } : await addMarketer(name);
      onClose();
      onSaved?.(saved);
    });
  const hide = (m: Marketer, hidden: boolean) =>
    run(async () => {
      await hideMarketer(m.id, hidden);
      onClose();
      if (hidden) undoToast(t('marketer.hidden', { name: m.name }), t('common.undo'), () => void hideMarketer(m.id, false));
    });
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={marketer ? t('marketer.one') : t('marketer.add')}>
      {keep.ask}
      <Stack gap="md" data-marketer-edit>
        <TextInput
          label={t('customer.name')}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="done"
          data-autofocus
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && (e.preventDefault(), void save())}
        />
        <Button size="lg" fullWidth loading={busy} disabled={!name.trim()} onClick={() => void save()} data-marketer-save>
          {t('common.save')}
        </Button>
        {marketer && (
          <Button variant="subtle" color="gray" fullWidth loading={busy} onClick={() => void hide(marketer, !marketer.hiddenAt)} data-marketer-hide>
            {t(marketer.hiddenAt ? 'marketer.show' : 'marketer.hide')}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}

/** Settings → «Маркетологи». */
export function MarketersTab() {
  const { t } = useTranslation();
  const list = useMarketers();
  const [edit, setEdit] = useState<Marketer | 'new' | null>(null);
  return (
    <Stack gap="md">
      {!!list?.length && (
        <List>
          {list.map((m) => (
            <ListRow key={m.id} onClick={() => setEdit(m)} chevron left={<PersonAvatar name={m.name} muted={!!m.hiddenAt} />} title={m.name} subtitle={m.hiddenAt ? t('marketer.off') : undefined} />
          ))}
        </List>
      )}
      <Button variant="light" leftSection={<IconPlus size={18} />} w="fit-content" onClick={() => setEdit('new')} data-marketer-add>
        {t('marketer.add')}
      </Button>
      <SheetFor value={edit} keyboard>
        {(m, o) => <MarketerEdit opened={o} marketer={m === 'new' ? undefined : m} onClose={() => setEdit(null)} />}
      </SheetFor>
    </Stack>
  );
}
