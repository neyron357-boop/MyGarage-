import { ActionIcon, Modal, SegmentedControl, Stack as Col, Switch, Text, TextInput } from '@mantine/core';
import { IconAlertTriangle, IconBolt, IconBrandWhatsapp, IconCheck, IconClock, IconMapPin, IconMessage2, IconRefresh, IconSend, IconTrash, IconUsersGroup, type Icon } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { dubaiDate, dubaiTime } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import { clock, minutesOf } from '../../domain/notify';
import type { Lang } from '../../domain/types';
import { eveFits } from '../../domain/remind';
import { waAutoOf, type WaAuto } from '../../domain/waAuto';
import { canBeSelf, chatOf, isRemind, modeOf, opOfKey, REMIND_MAX, ruleOf, SCAN_WAIT, SELF_GROUPS, SELF_OPS, SELF_OVERS, SELF_SUMS, selfWaits, type SelfGroup, type SelfMode, type SelfOp, type WaSelf } from '../../domain/waSelf';
import { waitingReminds } from '../../services/remindSelf';
import { getSettings } from '../../services/settings';
import { retrySend, saveWaAuto, setClients, setSelfMode, setSelfRule } from '../../services/waAuto';
import { dropOutbox, goNowWa, outboxStatus } from '../../services/waOutbox';
import { keepRemind, SELF_SIGN } from '../../services/waSelf';
import { waCan, type OutboxFace } from '../../services/whatsapp';
import { FormRow, List, ListRow, PageHeader, PageSkeleton, RowGroup, ScrollTabs, TimeField } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useScreenLiveQuery } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { useWaSel } from '../../ui/waSel';
import { ChatPicker } from './ChatPicker';
import { OP_LABEL, OP_META, sampleOf } from './waOps';

/*
 * «WhatsApp → Автоматизация» (v0.79, the user: «все эти внедрения — с возможностями самостоятельных настроек»). v1.122 (the owner,
 * 24/12: «хорошая детальная настройка, которую я сам могу отрегулировать и поставить на те операции, на которых я хочу»): three pages.
 * «Отправка» — by whom it goes to, each operation with its mode («Выкл · Проверяю · Авто», a tap — its own rules and what the message
 * looks like), one switch that stops all of «Авто», the quiet hours, what waits to go and what went; v1.124 — the customers' reminders
 * among them («Проверяю» — «Зам», as before), with the hours customers are written to. «Чтение» — what the AI reads off the
 * chats. «Поставщики» — the requests and their answers. Kept with the garage's settings (every device the same).
 */

type Section = keyof WaAuto;

function On({ label, value, onChange, mark, hint }: { label: ReactNode; value: boolean; onChange: (v: boolean) => void; mark: string; /** A word before the switch. */ hint?: string }) {
  return (
    <FormRow label={label}>
      {hint && (
        <Text span c="dimmed" mr={10} style={{ alignSelf: 'center' }}>
          {hint}
        </Text>
      )}
      <Switch checked={value} onChange={(e) => onChange(e.currentTarget.checked)} aria-label={typeof label === 'string' ? label : undefined} data-wa-auto={mark} />
    </FormRow>
  );
}

/** A choice of a few, as chips. */
function Chips<T extends string | number>({ value, options, onChange, mark }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void; mark: string }) {
  return (
    <div className="chip-row wrap" role="group">
      {options.map((o) => (
        <button key={String(o.v)} type="button" className="chip" data-active={value === o.v} aria-pressed={value === o.v} onClick={() => onChange(o.v)} data-wa-auto={`${mark}:${o.v}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A row whose choices are many: its label above them. */
function Stack({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ios-row wa-auto-stack">
      <span className="label">{label}</span>
      {children}
    </div>
  );
}

type Tab = 'send' | 'read' | 'suppliers';
const TABS: Tab[] = ['send', 'read', 'suppliers'];
type ToGroup = Exclude<SelfGroup, 'client' | 'remind'>;

const RowIcon = ({ icon: I, color }: { icon: Icon; color: string }) => (
  <span className="row-icon" style={{ background: `var(--mantine-color-${color}-6)` }} aria-hidden>
    <I size={18} stroke={2.1} />
  </span>
);

/** «2 мин», «1 ч». */
function useSpan() {
  const { t } = useTranslation();
  return (min: number) => (min < 60 ? `${min} ${t('wa.auto.minShort')}` : `${min / 60} ${t('wa.auto.h')}`);
}

/** The words of WhatsApp (*bold*) as they look there. */
const Words = ({ text }: { text: string }) => <>{text.split(/(\*[^*\n]+\*)/).map((x, i) => (/^\*[^*\n]+\*$/.test(x) ? <b key={i}>{x.slice(1, -1)}</b> : x))}</>;

interface Garage {
  name?: string;
  googleMapsUrl?: string;
}

/** What the message looks like, with the settings as they are. */
function Sample({ s, op, garage }: { s: WaAuto; op: SelfOp; garage?: Garage }) {
  const { t } = useTranslation();
  const files = [
    op.startsWith('client.') && s.client.photos > 0 && t('wa.auto.photos'),
    (op.startsWith('work.') || op === 'wash.on') && t('wa.auto.photos'),
    (op === 'boss.invoice' || op === 'boss.estimate') && s.boss.pdf && 'PDF',
    op === 'boss.expense' && s.boss.photo && t('wa.auto.receipt'),
    op === 'boss.daily' && 'PDF · Excel',
  ].filter(Boolean);
  const text = sampleOf(s, op, dubaiDate(), garage);
  return (
    <div className="wa-auto-sample" data-wa-sample>
      {files.length > 0 && <span className="wa-auto-sample-file">{files.join(' · ')}</span>}
      {text && <Words text={text} />}
    </div>
  );
}

/** «Авто» picked, and its chat became a group since: it waits for a look — and says so. */
const shownMode = (s: WaAuto, op: SelfOp, can: boolean): SelfMode => {
  const m = modeOf(s, op);
  return m === 'self' && !can ? 'ask' : m;
};

/** One operation: not sent · looked at first · by itself — and its rules once it goes by itself. */
function OpSheet({ s, op, can, opened, onClose, content, garage }: { s: WaAuto; op: SelfOp; garage?: Garage; /** Its chat may get it without a look (domain/waSelf.ts). */ can: boolean; opened: boolean; onClose: () => void; /** Its own part of the message (the receipt's photo, the PDF). */ content?: ReactNode }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const span = useSpan();
  const mode = shownMode(s, op, can);
  const rule = ruleOf(s, op);
  const set = (patch: Parameters<typeof setSelfRule>[1]) => void run(() => setSelfRule(op, patch));
  const remind = isRemind(op);
  // (known to be an older server — not one that is away)
  const old = useWaSel((x) => !!x.status && !x.status.until);
  // (what lies there now is the person's: «Авто» writes only of what comes due after it)
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!remind || !opened) return;
    let on = true;
    void waitingReminds().then((n) => on && setLeft(n[op] ?? 0), () => undefined);
    return () => void (on = false);
  }, [remind, opened, op, mode]);
  const block = (label: string, chips: ReactNode) => (
    <div>
      <Text size="sm" fw={500} mb={6}>
        {label}
      </Text>
      {chips}
    </div>
  );
  return (
    <Modal opened={opened} onClose={onClose} title={t(OP_LABEL[op])}>
      <Col gap="md" className="wa-auto" data-wa-op-sheet={op}>
        <div>
          <SegmentedControl
            fullWidth
            value={mode}
            onChange={(v) => {
              haptic('light');
              void run(() => setSelfMode(op, v as SelfMode));
            }}
            data={(remind ? (['ask', 'self'] as const) : (['off', 'ask', 'self'] as const)).map((v) => ({ value: v, label: t(`wa.auto.mode.${v}`), disabled: v === 'self' && !can }))}
            data-wa-op-mode={mode}
          />
          <Text size="sm" c="dimmed" ta="center" mt={8} data-wa-op-hint>
            {[remind && op === 'remind.booking' && mode === 'self' && !s.self.paused && (old || !eveFits(s, dubaiDate())) ? t(old ? 'wa.auto.remind.server' : 'wa.auto.remind.noRoom') : t(!can && mode !== 'off' ? 'wa.auto.groupChat' : mode === 'self' && s.self.paused ? 'wa.auto.paused' : `wa.auto.${remind ? 'remind.hint' : 'modeHint'}.${mode}`), left > 0 && t('wa.auto.remind.left', { n: left })].filter(Boolean).join(' · ')}
          </Text>
        </div>
        {mode === 'self' && (
          <>
            {op === 'boss.daily' ? null : block(t('wa.auto.when'), <Chips value={rule.wait} options={selfWaits(op).map((n) => ({ v: n, label: n ? span(n) : t('wa.auto.now') }))} onChange={(v) => set({ wait: v })} mark="self-wait" />)}
            {SELF_SUMS.includes(op) && block(t('wa.auto.over'), <Chips value={rule.over} options={SELF_OVERS.map((n) => ({ v: n, label: n ? (n / 100).toLocaleString('en-US') : t('wa.auto.overOff') }))} onChange={(v) => set({ over: v })} mark="self-over" />)}
            {op !== 'boss.daily' && (
              <div className="ios-group">
                {/* (a receipt off the camera waits a while for its job to be picked) */}
                {op === 'boss.expense' && <On label={t('wa.auto.noJob')} hint={rule.noJob ? t('wa.auto.in', { t: span(Math.max(rule.wait, SCAN_WAIT)) }) : undefined} value={rule.noJob} onChange={(v) => set({ noJob: v })} mark="self-nojob" />}
                {remind && <On label={t('wa.auto.remind.company')} value={rule.company} onChange={(v) => set({ company: v })} mark="self-company" />}
                {!remind && s.self.from !== s.self.to && <On label={t('wa.auto.night')} value={rule.night} onChange={(v) => set({ night: v })} mark="self-night" />}
              </div>
            )}
          </>
        )}
        {mode !== 'off' && content && <div className="ios-group">{content}</div>}
        {mode !== 'off' && block(t('wa.auto.sample'), <Sample s={s} op={op} garage={garage} />)}
      </Col>
    </Modal>
  );
}

const STATE_ICON: Record<string, Icon> = { sent: IconCheck, failed: IconAlertTriangle, queued: IconClock, sending: IconClock };

/** What waits to go, what went and what did not: those waiting first, the soonest on top. */
function Queue() {
  const { t } = useTranslation();
  const { run } = useAction();
  const outbox = useWaSel((x) => x.outbox);
  const [queue, setQueue] = useState<OutboxFace[] | null>(null);
  const load = () => void outboxStatus().then((r) => setQueue(r.items), () => setQueue([]));
  useEffect(() => {
    if (waCan()) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The stream says what changed, and what came since the page was opened: the list follows.
  const order = (q: OutboxFace) => (q.state === 'failed' ? 0 : q.state === 'sent' ? 2 : 1);
  const live = (queue ? Object.values({ ...Object.fromEntries(queue.map((q) => [q.key, q])), ...outbox }) : undefined)
    ?.filter((q) => q.state !== 'dropped' && q.state !== 'none')
    .sort((a, b) => order(a) - order(b) || (order(a) === 1 ? (a.after ?? 0) - (b.after ?? 0) : (b.at ?? 0) - (a.at ?? 0)));
  const at = (ms: number) => {
    const d = new Date(ms);
    return t(dubaiDate(d) > dubaiDate() ? 'wa.confirm.atTomorrow' : 'wa.confirm.at', { time: dubaiTime(d.toISOString()) });
  };
  return (
    <div className="notify-group">
      <div className="group-title">
        <span>{t('wa.auto.queue')}</span>
        <ActionIcon variant="subtle" size={32} radius="xl" ml="auto" aria-label={t('wa.gate.retry')} onClick={load}>
          <IconRefresh size={18} />
        </ActionIcon>
      </div>
      {live === undefined ? null : live.length === 0 ? (
        <Text c="dimmed" px={4}>
          {t('wa.auto.queueEmpty')}
        </Text>
      ) : (
        <List>
          {live.slice(0, 40).map((q) => {
            const color = q.state === 'failed' ? 'red' : q.state === 'sent' ? 'green' : 'orange';
            const op = opOfKey(q.key);
            const self = !!q.title?.startsWith(SELF_SIGN);
            const held = q.state === 'held';
            const waits = q.state === 'queued' && !!q.after && q.after > Date.now();
            const name = q.title?.replace(SELF_SIGN, '');
            const kind = q.key.split(':')[0];
            return (
              <ListRow
                key={q.key}
                left={<RowIcon icon={STATE_ICON[q.state] ?? IconClock} color={color} />}
                title={<span data-wa-queue={q.state}>{name || t(`wa.auto.kind.${kind}`, { defaultValue: 'WhatsApp' })}</span>}
                titleClamp={2}
                subtitle={
                  <>
                    {self && <IconBolt size={14} className="wa-queue-self" aria-label={t('wa.auto.mode.self')} />}
                    {[op ? t(OP_LABEL[op]) : '', waits ? t('wa.boss.goes', { when: at(q.after!) }) : t(`wa.auto.state.${q.state}`), !waits && q.at ? dubaiTime(new Date(q.at).toISOString()) : '', q.error ?? ''].filter(Boolean).join(' · ')}
                  </>
                }
                right={
                  q.state === 'failed' || q.state === 'queued' || held ? (
                    <span className="wa-queue-actions">
                      {/* (a customer's reminder that did not go is in «Зам», written from there as things are now) */}
                      {((q.state === 'failed' && !(op && isRemind(op))) || waits || held) && (
                        <ActionIcon variant="light" size={36} radius="xl" aria-label={t(q.state === 'failed' ? 'wa.gate.retry' : 'wa.auto.sendNow')} onClick={() => void run(async () => (await (q.state !== 'failed' ? goNowWa(q.key) : retrySend(q.key)), load()))} data-wa-queue-now>
                          {q.state === 'failed' ? <IconRefresh size={17} /> : <IconSend size={17} />}
                        </ActionIcon>
                      )}
                      <ActionIcon variant="light" color="red" size={36} radius="xl" aria-label={t('common.delete')} onClick={() => void run(async () => (await dropOutbox(q.key), op && isRemind(op) && keepRemind({ key: q.key, customerId: q.key.split(':')[2], at: Date.now(), off: true }), load()))} data-wa-queue-drop>
                        <IconTrash size={17} />
                      </ActionIcon>
                    </span>
                  ) : undefined
                }
              />
            );
          })}
        </List>
      )}
    </div>
  );
}

export function WaAutoPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { run } = useAction();
  const span = useSpan();
  const [params, setParams] = useSearchParams();
  const tab: Tab = TABS.find((x) => x === params.get('tab')) ?? 'send';
  const canPlace = useWaSel((s) => !!s.status?.placeAsk);
  const data = useScreenLiveQuery(async () => ({ s: waAutoOf((await getSettings()).waAuto), garage: await getSettings().then(({ name, googleMapsUrl }): Garage => ({ name, googleMapsUrl })), groups: (await db.customers.toArray()).filter((c) => c.waGroup && !c.archivedAt) }), []);
  const [picking, setPicking] = useState<{ section: ToGroup; then?: SelfOp } | null>(null);
  const [op, setOp] = useState<SelfOp | null>(null);
  const [content, setContent] = useState<SelfGroup | null>(null);
  if (!data) return <PageSkeleton />;
  const { s } = data;
  const can = (o: SelfOp) => canBeSelf(s, o, data.groups.map((c) => c.waGroup!.chat));
  const save = <K extends Section>(section: K, patch: Partial<WaAuto[K]>) => void run(() => saveWaAuto(section, patch));
  const langRow = (section: 'work' | 'client' | 'boss' | 'todo', value: Lang, label = t('wa.auto.lang')) => (
    <FormRow label={label}>
      {/* Русский first, as the language switch of «Оформление» (Р11). */}
      <Chips value={value} options={[{ v: 'ru', label: 'Русский' }, { v: 'en', label: 'English' }]} onChange={(v) => save(section, { lang: v })} mark={`${section}-lang`} />
    </FormRow>
  );
  const time = (key: 'from' | 'to', label: string) => (
    <FormRow label={label}>
      <TimeField value={clock(s.self[key])} onSave={(v) => save('self', { [key]: minutesOf(v)! } as Partial<WaSelf>)} aria-label={label} data-wa-self-time={key} />
    </FormRow>
  );
  const { clients } = s.self;
  /** How an operation goes, in a line: «через 2 мин · до 1,000 AED». */
  const ruleLine = (o: SelfOp) => {
    const r = ruleOf(s, o);
    if (isRemind(o)) return modeOf(s, o) !== 'self' || s.self.paused ? undefined : o === 'remind.booking' ? t(eveFits(s, dubaiDate()) ? 'wa.auto.remind.eve' : 'wa.auto.remind.noRoom') : clients.from === clients.to ? t('wa.auto.in', { t: span(r.wait) }) : `${clock(clients.from)}–${clock(clients.to)}`;
    if (o === 'boss.daily') return t('wa.auto.dailyWhen');
    return shownMode(s, o, can(o)) === 'self' && !s.self.paused ? [r.wait ? t('wa.auto.in', { t: span(r.wait) }) : t('wa.auto.atOnce'), SELF_SUMS.includes(o) && r.over ? t('wa.auto.upTo', { sum: formatAed(r.over).replace(/\.00/, '') }) : '', r.night ? t('wa.auto.atNight') : ''].filter(Boolean).join(' · ') : undefined;
  };
  const anySelf = SELF_OPS.some((o) => modeOf(s, o) === 'self');
  // (the customers have hours of their own)
  const anyQuiet = SELF_OPS.some((o) => !isRemind(o) && modeOf(s, o) === 'self');
  // (its own switch under a pause of everything: the pause stays in sight while it holds the location back)
  const place = canPlace && s.chats.place;
  const opRow = (o: SelfOp) => {
    const g = o.split('.')[0] as SelfGroup;
    const mode = shownMode(s, o, can(o));
    const none = g !== 'client' && g !== 'remind' && !chatOf(s, o);
    const m = OP_META[o];
    const on = mode !== 'off' && !none;
    return (
      <ListRow
        key={o}
        // (nobody to send it to: the chat is picked first)
        onClick={() => (none ? setPicking({ section: g as ToGroup, then: o }) : setOp(o))}
        chevron
        dim={!on}
        left={<RowIcon icon={m.icon} color={on ? m.color : 'gray'} />}
        title={
          <span data-wa-op={o} data-mode={mode}>
            {t(OP_LABEL[o])}
          </span>
        }
        subtitle={on ? ruleLine(o) : undefined}
        right={
          none ? undefined : (
            <span className="wa-op-mode" data-mode={mode} data-paused={(mode === 'self' && s.self.paused) || undefined}>
              {mode === 'self' && <IconBolt size={15} stroke={2.2} aria-hidden />}
              {t(`wa.auto.mode.${mode}`)}
            </span>
          )
        }
      />
    );
  };
  const group = (g: SelfGroup, extra?: ReactNode) => {
    const to = g === 'client' || g === 'remind' ? undefined : s[g].to;
    return (
      <div className="notify-group" data-wa-group={g}>
        <div className="group-title">{t(g === 'remind' ? 'wa.auto.customers' : `wa.auto.${g}`)}</div>
        <List>
          {g !== 'client' && g !== 'remind' && (
            <ListRow
              onClick={() => setPicking({ section: g })}
              chevron
              left={<RowIcon icon={g === 'boss' ? IconBrandWhatsapp : IconUsersGroup} color={to ? 'green' : 'gray'} />}
              title={
                <Text span inherit c={to ? undefined : 'cobalt.6'} fw={to ? undefined : 600} data-wa-target={g}>
                  {to?.name || t('wa.auto.pickChat')}
                </Text>
              }
            />
          )}
          {SELF_GROUPS[g].map(opRow)}
          {extra}
          {(g !== 'remind' || SELF_GROUPS.remind.some((o) => modeOf(s, o) === 'self')) && (
            <ListRow onClick={() => setContent(g)} chevron left={<RowIcon icon={g === 'remind' ? IconClock : IconMessage2} color="gray" />} title={<span data-wa-content={g}>{t(g === 'remind' ? 'wa.auto.remind.hours' : 'wa.auto.content')}</span>} />
          )}
        </List>
        {g === 'client' && !data.groups.length && <div className="group-note">{t('wa.auto.clientNote')}</div>}
      </div>
    );
  };
  // When the wash is written to: a line of the job with one of these words.
  const washWords = (
    <Stack label={t('wa.auto.words')}>
      <TextInput
        variant="unstyled"
        // Each word once (Р11: «CAR WASH, WASH, WASH»).
        defaultValue={[...new Set(s.wash.words.map((w) => w.trim()).filter(Boolean))].join(', ')}
        onBlur={(e) => save('wash', { words: e.currentTarget.value.split(',').map((w) => w.trim()).filter(Boolean) })}
        aria-label={t('wa.auto.words')}
        data-wa-auto="wash-words"
      />
    </Stack>
  );
  const hour = (key: 'from' | 'to') => (
    <FormRow label={t(`wa.auto.remind.${key}`)}>
      <TimeField value={clock(clients[key])} onSave={(v) => run(() => setClients({ [key]: minutesOf(v)! }))} aria-label={t(`wa.auto.remind.${key}`)} data-wa-clients-time={key} />
    </FormRow>
  );
  const contentRows = (g: SelfGroup) =>
    g === 'remind' ? (
      <>
        {hour('from')}
        {hour('to')}
        <Stack label={t('wa.auto.remind.max')}>
          <Chips value={clients.max} options={REMIND_MAX.map((n) => ({ v: n, label: String(n) }))} onChange={(v) => run(() => setClients({ max: v }))} mark="clients-max" />
        </Stack>
      </>
    ) : g === 'boss' ? (
      <>
        <On label={t('wa.auto.pdf')} value={s.boss.pdf} onChange={(v) => save('boss', { pdf: v })} mark="boss-pdf" />
        <On label={t('wa.auto.receipt')} value={s.boss.photo} onChange={(v) => save('boss', { photo: v })} mark="boss-photo" />
        {langRow('boss', s.boss.lang)}
      </>
    ) : g === 'work' ? (
      <>
        <On label={t('wa.auto.complaint')} value={s.work.complaint} onChange={(v) => save('work', { complaint: v })} mark="work-complaint" />
        <On label={t('wa.auto.lines')} value={s.work.lines} onChange={(v) => save('work', { lines: v })} mark="work-lines" />
        <On label={t('wa.auto.mechanics')} value={s.work.mechanics} onChange={(v) => save('work', { mechanics: v })} mark="work-mechanics" />
        {langRow('work', s.work.lang)}
      </>
    ) : g === 'client' ? (
      <>
        <On label={t('wa.auto.driver')} value={s.client.driver} onChange={(v) => save('client', { driver: v })} mark="client-driver" />
        <On label={t('wa.auto.mileage')} value={s.client.mileage} onChange={(v) => save('client', { mileage: v })} mark="client-mileage" />
        <On label={t('wa.auto.lines')} value={s.client.lines} onChange={(v) => save('client', { lines: v })} mark="client-lines" />
        <On label={t('wa.auto.complaint')} value={s.client.complaint} onChange={(v) => save('client', { complaint: v })} mark="client-complaint" />
        <Stack label={t('wa.auto.photos')}>
          <Chips value={s.client.photos} options={[0, 1, 2, 3, 4].map((n) => ({ v: n, label: String(n) }))} onChange={(v) => save('client', { photos: v })} mark="client-photos" />
        </Stack>
        {langRow('client', s.client.lang)}
      </>
    ) : (
      <>
        <FormRow label={t('wa.auto.caption')}>
          <TextInput variant="unstyled" defaultValue={s.wash.caption} onBlur={(e) => save('wash', { caption: e.currentTarget.value.trim() || 'CAR WASH' })} aria-label={t('wa.auto.caption')} styles={{ input: { textAlign: 'right' } }} data-wa-auto="wash-caption" />
        </FormRow>
        <On label={t('wa.auto.plate')} value={s.wash.plate} onChange={(v) => save('wash', { plate: v })} mark="wash-plate" />
      </>
    );
  return (
    <>
      <PageHeader title={t('wa.auto.title')} eyebrow="WhatsApp" back="/whatsapp/setup" />
      <div className="wa-auto">
        <ScrollTabs segmented value={tab} onChange={(v) => setParams(v === 'send' ? {} : { tab: v }, { replace: true })} items={TABS.map((v) => ({ value: v, label: t(`wa.auto.tabs.${v}`) }))} mb="0" />

        {tab === 'send' && (
          <>
            {(anySelf || (s.self.paused && place)) && (
              <RowGroup note={s.self.paused ? t('wa.auto.paused') : undefined}>
                <FormRow label={t('wa.auto.self')}>
                  <Switch checked={!s.self.paused} onChange={(e) => save('self', { paused: !e.currentTarget.checked })} aria-label={t('wa.auto.self')} data-wa-self-pause />
                </FormRow>
                {!s.self.paused && anyQuiet && (
                  <>
                    {/* A row each: a time field is as wide as the phone's own format makes it. */}
                    {time('from', t('wa.auto.quietFrom'))}
                    {time('to', t('wa.auto.quietTo'))}
                  </>
                )}
              </RowGroup>
            )}
            {group('boss')}
            {group(
              'remind',
              /* v1.120: asked where the garage is — its location goes by itself (a server that does it only) */
              canPlace && (
                <ListRow
                  dim={!s.chats.place}
                  left={<RowIcon icon={IconMapPin} color={s.chats.place ? 'green' : 'gray'} />}
                  title={t('wa.auto.chatsPlace')}
                  right={<Switch checked={s.chats.place} onChange={(e) => save('chats', { place: e.currentTarget.checked })} aria-label={t('wa.auto.chatsPlace')} data-wa-auto="chats-place" />}
                />
              ),
            )}
            {group('work')}
            {group(
              'client',
              data.groups.map((c) => <ListRow key={c.id} data-route={`/customers/${c.id}`} onClick={() => navigate(`/customers/${c.id}`)} chevron left={<RowIcon icon={IconUsersGroup} color="green" />} title={(c.type === 'company' && c.companyName) || c.name} subtitle={c.waGroup?.name} />),
            )}
            {group('wash')}
            <Queue />
          </>
        )}

        {tab === 'read' && (
          <>
            {/* v1.140 (the audit of 30/12, №35): one language of what the AI writes, whichever device reads */}
            <RowGroup>{langRow('todo', s.todo.lang, t('wa.auto.aiLang'))}</RowGroup>
            {/* v1.12, v1.80: the work group's talk into the jobs' notes; the mechanics' photos of the new oil — the oil change on the car's job */}
            <RowGroup title={t('wa.auto.work')}>
              <On label={t('wa.auto.workNotes')} value={s.work.notes} onChange={(v) => save('work', { notes: v })} mark="work-notes" />
              <On label={t('wa.auto.workPhotos')} value={s.work.photos} onChange={(v) => save('work', { photos: v })} mark="work-photos" />
            </RowGroup>
            {/* v1.80 (note #58): the wash's photos and prices — the wash on the car's job at its price; the customer's price over it, before VAT */}
            <RowGroup title={t('wa.auto.wash')}>
              <On label={t('wa.auto.washRead')} value={s.wash.read} onChange={(v) => save('wash', { read: v })} mark="wash-read" />
              {s.wash.read && (
                <Stack label={t('wa.auto.washMarkup')}>
                  <Chips value={s.wash.markup} options={[0, 5, 10, 15, 20].map((n) => ({ v: n, label: n ? `+${n} AED` : t('wa.auto.washMarkupOff') }))} onChange={(v) => save('wash', { markup: v })} mark="wash-markup" />
                </Stack>
              )}
            </RowGroup>
            {/* v1.14: the customers' chats — what matters in them into their jobs' notes */}
            <RowGroup title={t('wa.auto.chats')} note={t('wa.auto.chatsNote')}>
              <On label={t('wa.auto.chatsNotes')} value={s.chats.notes} onChange={(v) => save('chats', { notes: v })} mark="chats-notes" />
            </RowGroup>
            {/* v1.64: the day's things to do — what any chat asks of the manager, and what they promised */}
            <RowGroup title={t('wa.auto.todo')} note={t('wa.auto.todoNote')}>
              <On label={t('wa.auto.todoOn')} value={s.todo.on} onChange={(v) => save('todo', { on: v })} mark="todo-on" />
              <On label={t('wa.auto.todoPersonal')} value={s.todo.personal} onChange={(v) => save('todo', { personal: v })} mark="todo-personal" />
              <On label={t('wa.auto.todoGroups')} value={s.todo.groups} onChange={(v) => save('todo', { groups: v })} mark="todo-groups" />
            </RowGroup>
          </>
        )}

        {tab === 'suppliers' && (
          <RowGroup title={t('wa.auto.suppliers')} note={t('wa.auto.suppliersNote')}>
            <Stack label={t('wa.auto.gap')}>
              <Chips value={s.ask.gapSec} options={[5, 8, 15, 30].map((n) => ({ v: n, label: `${n} ${t('wa.auto.sec')}` }))} onChange={(v) => save('ask', { gapSec: v })} mark="ask-gap" />
            </Stack>
            {/* v1.10: in turn — how long each supplier is given before the next one is asked */}
            <Stack label={t('wa.auto.turnMin')}>
              <Chips value={s.ask.turnMin} options={[10, 20, 30, 60].map((n) => ({ v: n, label: `${n} ${t('wa.auto.minShort')}` }))} onChange={(v) => save('ask', { turnMin: v })} mark="ask-turn" />
            </Stack>
            {/* v1.19.9: a supplier's «нет в наличии» about a part for a make — remembered so many days: not picked by itself, low */}
            <Stack label={t('wa.auto.noDays')}>
              <Chips value={s.ask.noDays} options={[0, 3, 7, 14].map((n) => ({ v: n, label: n ? t('wa.auto.daysN', { count: n }) : t('wa.auto.noDaysOff') }))} onChange={(v) => save('ask', { noDays: v })} mark="ask-no-days" />
            </Stack>
            <Stack label={t('wa.auto.max')}>
              <Chips value={s.ask.max} options={[5, 10, 15, 20].map((n) => ({ v: n, label: String(n) }))} onChange={(v) => save('ask', { max: v })} mark="ask-max" />
            </Stack>
            <On label={t('wa.auto.read')} value={s.ask.read} onChange={(v) => save('ask', { read: v })} mark="ask-read" />
            {s.ask.read && (
              <>
                <Stack label={t('wa.auto.prices')}>
                  <Chips
                    value={s.ask.prices}
                    options={[
                      { v: 'offers', label: t('wa.auto.pricesOffers') },
                      { v: 'cost', label: t('wa.auto.pricesCost') },
                      { v: 'price', label: t('wa.auto.pricesPrice') },
                    ]}
                    onChange={(v) => save('ask', { prices: v })}
                    mark="ask-prices"
                  />
                </Stack>
                <FormRow label={t('wa.auto.prefer')}>
                  <Chips
                    value={s.ask.prefer}
                    options={[
                      { v: 'oem', label: t('offer.oem') },
                      { v: 'cheap', label: t('wa.auto.cheap') },
                    ]}
                    onChange={(v) => save('ask', { prefer: v })}
                    mark="ask-prefer"
                  />
                </FormRow>
                <FormRow label={t('wa.auto.vat')}>
                  <Chips
                    value={s.ask.vat}
                    options={[
                      { v: 'net', label: t('wa.auto.vatNet') },
                      { v: 'gross', label: t('wa.auto.vatGross') },
                    ]}
                    onChange={(v) => save('ask', { vat: v })}
                    mark="ask-vat"
                  />
                </FormRow>
              </>
            )}
          </RowGroup>
        )}
      </div>
      <SheetFor value={op} keyboard>
        {(o, opened) => (
          <OpSheet
            s={s}
            op={o}
            can={can(o)}
            garage={data.garage}
            opened={opened}
            onClose={() => setOp(null)}
            content={
              o === 'boss.expense' ? (
                <On label={t('wa.auto.receipt')} value={s.boss.photo} onChange={(v) => save('boss', { photo: v })} mark="op-photo" />
              ) : o === 'boss.invoice' || o === 'boss.estimate' ? (
                <On label="PDF" value={s.boss.pdf} onChange={(v) => save('boss', { pdf: v })} mark="op-pdf" />
              ) : o === 'wash.on' ? (
                washWords
              ) : undefined
            }
          />
        )}
      </SheetFor>
      <SheetFor value={content} keyboard>
        {(g, opened) => (
          <Modal opened={opened} onClose={() => setContent(null)} title={g === 'remind' ? t('wa.auto.remind.hours') : `${t('wa.auto.content')} · ${t(`wa.auto.${g}`)}`}>
            <Col gap="md" className="wa-auto" data-wa-content-sheet={g}>
              <div className="ios-group">{contentRows(g)}</div>
              {g !== 'remind' && <Sample s={s} op={g === 'boss' ? 'boss.invoice' : g === 'work' ? 'work.agreed' : g === 'client' ? 'client.done' : 'wash.on'} />}
            </Col>
          </Modal>
        )}
      </SheetFor>
      <SheetFor value={picking}>
        {(p, o) => (
          <ChatPicker
            opened={o}
            kind={p.section === 'boss' ? 'person' : 'group'}
            title={t(`wa.auto.${p.section}`)}
            onClose={() => setPicking(null)}
            onPick={(to) => {
              save(p.section, { to } as Partial<WaAuto[ToGroup]>);
              if (p.then) setOp(p.then);
            }}
          />
        )}
      </SheetFor>
    </>
  );
}
