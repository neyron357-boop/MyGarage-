import { ActionIcon, Alert, Button, Checkbox, Group, Modal, NumberInput, SegmentedControl, Stack, Text, Textarea, TextInput } from '@mantine/core';
import {
  IconAlertTriangle, IconArrowBackUp, IconArrowsExchange, IconCamera, IconCircleCheckFilled, IconCircleDashed, IconChevronLeft, IconCircleX, IconClock, IconFileText, IconHelpCircle, IconHistory, IconLink, IconPackage, IconPackageImport,
  IconPencil, IconPlus, IconSearch, IconSend, IconShieldCheck, IconTool, IconTruck, IconUserX, type Icon,
} from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { formatDateTime } from '../../domain/dates';
import { formatPlate } from '../../domain/plates';
import { formatAed } from '../../domain/money';
import { causesOf, compareRows, disputable, missingOf, type DisputeCause } from '../../domain/parts/dispute';
import { partCounts } from '../../domain/parts/history';
import { DISPUTE_CAUSES, gotPn, issuesOf, knownPct, lastGot, oemSeal, openNeeds, overrideOf, statusOf, untouched, validConf, vinSeal } from '../../domain/parts/state';
import type { EvidenceKind, PartEvent, PartQuestion, PartState, PartStatus } from '../../domain/parts/types';
import type { Employee, OrderItem } from '../../domain/types';
import { waDigits } from '../../domain/whatsapp';
import { openPdf, partsReportPdf, viewPdf } from '../../services/documents';
import { openWhatsApp } from '../../services/messages';
import type { OrderBundle } from '../../services/orders';
import { readPartLabel } from '../../services/partLabel';
import {
  addPartPhotos, addProof, askable, askAiOfParts, askMechanic, askText, linkOff, mechanicsFor, mechanicUrl, partDo, partHints, partStops, partStory, sendToMechanic, takePart, takeWords, type JobParts, type MadeLink,
} from '../../services/partChecks';
import { MediaImage, ListRow, List, undoToast } from '../../ui/components';
import { CaptureButton } from '../../ui/CaptureButton';
import { copyText } from '../../ui/clipboard';
import { haptic } from '../../ui/haptics';
import { useAction, useScreenLiveQuery } from '../../ui/hooks';
import { PhotoViewer } from '../../ui/PhotoViewer';
import { AiMark } from '../ai/Ai';

/*
 * The parts' confirmations on the job (v1.133): one row above the lines while something of them waits, a word on a line, and this sheet —
 * the mechanic asked with one link, each part's card with what was asked, confirmed, ordered and come, and what to do about it. All of it
 * is the garage's server's word (services/partChecks.ts): here it is read and asked for.
 */

type Tone = 'gray' | 'orange' | 'yellow' | 'green' | 'blue' | 'red';
const LOOK: Record<PartStatus, { icon: Icon; tone: Tone }> = {
  legacy: { icon: IconCircleDashed, tone: 'gray' },
  draft: { icon: IconCircleDashed, tone: 'gray' },
  clarify: { icon: IconHelpCircle, tone: 'orange' },
  awaiting: { icon: IconClock, tone: 'yellow' },
  confirmed: { icon: IconCircleCheckFilled, tone: 'green' },
  correction: { icon: IconPencil, tone: 'red' },
  rejected: { icon: IconCircleX, tone: 'red' },
  oem: { icon: IconShieldCheck, tone: 'green' },
  ready: { icon: IconCircleCheckFilled, tone: 'green' },
  ordered: { icon: IconTruck, tone: 'blue' },
  received: { icon: IconPackageImport, tone: 'blue' },
  verified: { icon: IconPackage, tone: 'green' },
  installed: { icon: IconTool, tone: 'green' },
  wrong: { icon: IconAlertTriangle, tone: 'red' },
  returned: { icon: IconArrowBackUp, tone: 'gray' },
  cancelled: { icon: IconCircleX, tone: 'gray' },
};
const inkOf = (tone: Tone) => (tone === 'gray' ? 'var(--app-label-2)' : `var(--mantine-color-${tone}-light-color)`);

/** A part's state: its sign and its word, in its colour. */
export function PartBadge({ status, short, word }: { status: PartStatus; short?: boolean; word?: PartStatus | 'issue' }) {
  const { t } = useTranslation();
  const { icon: I, tone } = LOOK[status];
  return (
    <span className="pc-badge" style={{ color: inkOf(tone) }} data-part-state={status}>
      <I size={15} stroke={2} aria-hidden />
      {t(short ? `pc.short.${word ?? status}` : `pc.status.${status}`)}
    </span>
  );
}

/** The mechanic said it is another part, and the job's line still says the old one. */
const ahead = (p: PartState) => p.lineVer !== p.ver && p.versions[p.ver - 1]?.by.kind === 'mechanic';

/** On a line of the job: said only while someone has to act, or the mechanic's «yes» is there — nothing of a part nobody asked about. */
export function lineWord(p: PartState | undefined): PartStatus | 'issue' | undefined {
  if (!p || p.off || untouched(p)) return undefined;
  const s = statusOf(p);
  // (his version is ahead of the line: the manager takes it over by a tap)
  if (p.buy === 'none' && ahead(p)) return 'correction';
  if (s === 'draft' || s === 'legacy' || s === 'cancelled') return undefined;
  return issuesOf(p).length && !['wrong', 'rejected', 'correction', 'clarify'].includes(s) ? 'issue' : s;
}

const live = (b: OrderBundle, jp: JobParts | undefined): PartState[] =>
  jp ? [...jp.by.values()].filter((p) => !p.off && (!b.items.some((i) => i.id === p.id) || b.items.some((i) => i.id === p.id && !i.unconfirmed && i.approvalState !== 'declined' && i.approvalState !== 'cancelled'))) : [];

/** Above the lines while a mechanic is asked or something is out of step; a tap — the parts. */
export function PartsRow({ b, jp, onOpen }: { b: OrderBundle; jp: JobParts | undefined; onOpen: () => void }) {
  const { t } = useTranslation();
  const parts = live(b, jp).filter((p) => !untouched(p));
  if (!parts.length || !parts.some((p) => p.asked || p.first.by.kind === 'mechanic' || p.confs.length || issuesOf(p).length)) return null;
  const c = partCounts(parts);
  if (c.confirmed === c.all && !c.issues) return null;
  const bad = c.issues > 0;
  return (
    <ListRow
      onClick={onOpen}
      chevron
      data-route="parts-check"
      left={bad ? <IconAlertTriangle size={20} stroke={1.9} color="var(--mantine-color-red-6)" aria-hidden /> : <IconTool size={20} stroke={1.9} color="var(--mantine-color-orange-6)" aria-hidden />}
      title={<span data-parts-row>{t('pc.row', { n: c.confirmed, of: c.all })}</span>}
      subtitle={[c.clarify ? t('pc.nClarify', { n: c.clarify }) : '', bad ? t('pc.nIssues', { n: c.issues }) : ''].filter(Boolean).join(' · ') || undefined}
    />
  );
}

/* ---------- The sheet ---------- */

export function PartsCheckSheet({ b, jp, opened, onClose, part, onPart }: { b: OrderBundle; jp: JobParts | undefined; opened: boolean; onClose: () => void; part?: string; onPart: (id?: string) => void }) {
  const { t } = useTranslation();
  const p = part ? jp?.by.get(part) : undefined;
  const item = part ? b.items.find((i) => i.id === part) : undefined;
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      classNames={{ content: 'sheet-grouped', title: 'pc-head' }}
      title={
        part ? (
          <Group gap={4} wrap="nowrap">
            <ActionIcon variant="subtle" color="gray" size={36} radius="xl" aria-label={t('common.back')} onClick={() => onPart(undefined)} data-pc-back>
              <IconChevronLeft size={22} />
            </ActionIcon>
            <span className="pc-title">{p?.spec.name ?? item?.titleEn ?? ''}</span>
          </Group>
        ) : (
          t('pc.title')
        )
      }
      size="lg"
    >
      {part ? p ? <PartCard key={p.id} b={b} p={p} item={item} /> : <NoStory b={b} item={item} /> : <PartsList b={b} jp={jp} onPart={onPart} onClose={onClose} />}
    </Modal>
  );
}

/** A part from before, or one that has not reached the server: nothing is said of it that is not known. */
function NoStory({ b, item }: { b: OrderBundle; item?: OrderItem }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const old = !!item && !!b.order.createdAt;
  return (
    <Stack gap="md">
      <Alert color="gray" icon={<IconCircleDashed size={18} />} title={t('pc.status.legacy')}>
        {t('pc.noStory')}
      </Alert>
      {old && item && (
        <Button variant="default" leftSection={<IconHelpCircle size={18} />} loading={busy} onClick={() => run(async () => void (await partDo({ do: 'questions', part: item.id, questions: [] })))} data-pc-begin>
          {t('pc.begin')}
        </Button>
      )}
    </Stack>
  );
}

function PartsList({ b, jp, onPart, onClose }: { b: OrderBundle; jp: JobParts | undefined; onPart: (id: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const staff = useLiveQuery(() => db.employees.toArray(), []);
  const [to, setTo] = useState<string>();
  const [asking, setAsking] = useState(false);
  const [byHand, setByHand] = useState<{ text: string; url: string; phone?: string }>();
  if (!jp) return <Text c="dimmed">{t('pc.err.old')}</Text>;
  const parts = live(b, jp);
  const lines = askable(b.order, b.items);
  const wanting = lines.filter((i) => {
    const p = jp.by.get(i.id);
    return !p || !validConf(p) || (p.correction && p.correction.ver === p.ver);
  });
  const rows = [...parts, ...lines.filter((i) => !jp.by.has(i.id))];
  const c = partCounts(parts.filter((p) => !untouched(p)));
  const crew = mechanicsFor(b.order, staff ?? []);
  const mech = crew.find((e) => e.id === to) ?? crew[0];
  const links = (jp.job?.links ?? []).filter((l) => !l.off && l.until > new Date().toISOString());
  const nameOf = (id: string) => staff?.find((e) => e.id === id)?.name ?? '';
  const url = (l: MadeLink) => mechanicUrl(l);
  const plate = b.vehicle.plate ? formatPlate(b.vehicle.plate, 'en') : '';
  const ask = (e: Employee) =>
    run(async () => {
      const { link } = await askMechanic(b.order.id, e.id, wanting.map((i) => i.id));
      const text = askText(b, plate, url(link));
      setAsking(false);
      if ((await sendToMechanic(b.order.id, e, link, text, b.order.number)) === 'none') setByHand({ text, url: url(link), phone: e.phone });
      // (this sheet goes: «Проверить и отправить» comes in its place — opened from here, it would lie under it)
      else onClose();
      haptic('success');
    });
  const disputed = parts.filter(disputable);
  return (
    <Stack gap="md" data-parts-check>
      {c.all > 0 && (
        <div className="pc-counts tnum" data-pc-counts>
          <span>{t('pc.nParts', { n: c.all })}</span>
          <span style={{ color: inkOf('green') }}>{t('pc.nConfirmed', { n: c.confirmed })}</span>
          {c.pending > 0 && <span style={{ color: inkOf('yellow') }}>{t('pc.nPending', { n: c.pending })}</span>}
          {c.clarify > 0 && <span style={{ color: inkOf('orange') }}>{t('pc.nClarify', { n: c.clarify })}</span>}
          {c.issues > 0 && <span style={{ color: inkOf('red') }}>{t('pc.nIssues', { n: c.issues })}</span>}
        </div>
      )}
      <List>
        {rows.map((x) => {
          const p = 'events' in x ? x : undefined;
          const item = p ? b.items.find((i) => i.id === p.id) : (x as OrderItem);
          const conf = p && validConf(p);
          const status: PartStatus = p ? statusOf(p) : item && item.createdAt < jp.since ? 'legacy' : 'draft';
          const photo = p?.proofs.find((y) => ['old', 'part', 'sample', 'marked'].includes(y.kind))?.media ?? item?.mediaIds?.[0];
          const issue = p ? issuesOf(p)[0] : undefined;
          return (
            <ListRow
              key={x.id}
              onClick={() => onPart(x.id)}
              chevron
              data-route={`part-${x.id}`}
              left={photo ? <MediaImage id={photo} w={44} h={44} radius="10px" /> : <span className="pc-nophoto" aria-hidden><IconPackage size={20} stroke={1.7} /></span>}
              title={<span data-pc-part={x.id}>{p?.spec.name ?? item?.titleEn}</span>}
              subtitle={
                <span className="pc-sub">
                  <PartBadge status={status} />
                  {conf && <span>{t('pc.by', { name: conf.by.name, at: formatDateTime(conf.at) })}</span>}
                  {p?.spec.pn && <span className="tnum">{p.spec.pn}</span>}
                  {p && !item && <span>{t('pc.notOnJob')}</span>}
                  {issue && !['wrong', 'rejected', 'correction'].includes(issue) && <span style={{ color: inkOf('red') }}>{t(`pc.issue.${issue}`)}</span>}
                </span>
              }
            />
          );
        })}
      </List>
      {links.length > 0 && (
        <div>
          <div className="group-title">{t('pc.links')}</div>
          <List>
            {links.map((l) => (
              <ListRow
                key={l.id}
                left={<IconLink size={19} stroke={1.8} aria-hidden />}
                title={nameOf(l.to)}
                subtitle={`${l.opened ? t('pc.opened', { at: formatDateTime(l.opened) }) : t('pc.notOpened')} · ${t('pc.until', { at: formatDateTime(l.until) })}`}
                right={
                  <Button size="compact-md" variant="default" disabled={busy} data-pc-link-off onClick={() => run(async () => (await linkOff(b.order.id, l.id), undefined), 'pc.linkIsOff')}>
                    {t('pc.linkOff')}
                  </Button>
                }
              />
            ))}
          </List>
        </div>
      )}
      {asking && (
        <div className="ios-group" style={{ padding: 14 }} data-pc-asking>
          <Text fw={600} mb={8}>
            {t('pc.whom')}
          </Text>
          {crew.length ? (
            <div className="chip-row wrap">
              {crew.map((e) => (
                <button key={e.id} type="button" className="chip" data-active={mech?.id === e.id || undefined} onClick={() => setTo(e.id)} data-pc-mech={e.id}>
                  {e.name}
                </button>
              ))}
            </div>
          ) : (
            <Text c="dimmed">{t('pc.noMechanics')}</Text>
          )}
          {mech && (
            <Button fullWidth mt="md" size="md" leftSection={<IconSend size={18} />} loading={busy} onClick={() => ask(mech)} data-pc-send>
              {t('pc.make', { n: wanting.length, name: mech.name.split(' ')[0] })}
            </Button>
          )}
        </div>
      )}
      {byHand && (
        <div className="ios-group" style={{ padding: 14 }} data-pc-byhand>
          <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }} data-pc-text>
            {byHand.text}
          </Text>
          <Group grow mt="md" gap="xs">
            {byHand.phone && waDigits(byHand.phone) && (
              <Button color="green" onClick={() => openWhatsApp(byHand.phone!, byHand.text)}>
                WhatsApp
              </Button>
            )}
            <Button variant="default" onClick={() => void copyText(byHand.text).then((ok) => ok && haptic('selection'))} data-pc-copy>
              {t('common.copy')}
            </Button>
          </Group>
        </div>
      )}
      {!asking && wanting.length > 0 && (
        <Button size="md" leftSection={<IconTool size={18} />} onClick={() => setAsking(true)} data-pc-ask>
          {t('pc.ask', { n: wanting.length })}
        </Button>
      )}
      <Group grow gap="xs">
        <Button variant="default" leftSection={<IconFileText size={18} />} disabled={!parts.length || busy} onClick={() => void run(() => showReport(b, parts, t('pc.report')))} data-pc-report>
          {t('pc.report')}
        </Button>
        {disputed.length > 0 && (
          <Button variant="light" color="red" leftSection={<IconArrowsExchange size={18} />} onClick={() => onPart(disputed[0].id)} data-pc-review>
            {t('pc.review', { n: disputed.length })}
          </Button>
        )}
      </Group>
      {wanting.length > 0 && (
        <Button variant="subtle" color="gray" size="compact-md" leftSection={<AiMark size={15} />} loading={busy} onClick={() => run(async () => void (await askAiOfParts(b.order.id)), 'pc.aiDone')} data-pc-ai>
          {t('pc.ai')}
        </Button>
      )}
    </Stack>
  );
}

const showReport = async (b: OrderBundle, parts: PartState[], title: string) => {
  if (viewPdf(partsReportPdf(b.order.id, parts.map((p) => p.id)), title)) return;
  await openPdf(await partsReportPdf(b.order.id, parts.map((p) => p.id)));
};

/* ---------- One part ---------- */

type Pane = 'none' | 'oem' | 'override' | 'receive' | 'questions' | 'dispute' | 'proof' | 'supersede';

function PartCard({ b, p, item }: { b: OrderBundle; p: PartState; item?: OrderItem }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === 'en' ? 'en' : 'ru';
  const { run, busy } = useAction({ exclusive: true });
  const [pane, setPane] = useState<Pane>('none');
  const [tab, setTab] = useState<'now' | 'history' | 'compare'>(disputable(p) ? 'compare' : 'now');
  const [view, setView] = useState<number>();
  const hints = useScreenLiveQuery(() => partHints(p.id).then((r) => r.hints).catch(() => []), [p.id]);
  const stops = useLiveQuery(async () => (item ? ((await partStops(b.order, b.vehicle, [item])).get(item.id) ?? []) : []), [item, p.events.length]) ?? [];
  const conf = validConf(p);
  const status = statusOf(p);
  const issues = issuesOf(p);
  const pct = knownPct(p);
  const got = p.buy === 'received' ? lastGot(p) : undefined;
  const photos = [...(item?.mediaIds ?? []), ...(item?.diagramIds ?? []), ...p.proofs.map((x) => x.media)].filter((x, i, a) => a.indexOf(x) === i);
  const toTake = ahead(p);
  const done = () => setPane('none');
  const act = (body: Record<string, unknown> & { do: string }) => run(async () => (await partDo({ part: p.id, ...body }), haptic('success'), done()));
  const mark = (ok: boolean | undefined, word: string): ReactNode => (
    <span className="pc-seal" style={{ color: inkOf(ok === undefined ? 'gray' : ok ? 'green' : 'red') }}>
      {ok === undefined ? <IconCircleDashed size={16} aria-hidden /> : ok ? <IconCircleCheckFilled size={16} aria-hidden /> : <IconAlertTriangle size={16} aria-hidden />}
      {word}
    </span>
  );
  const seal = (s: ReturnType<typeof oemSeal>, k: 'oem' | 'vin') => mark(s === 'ok' ? true : s === 'bad' ? false : undefined, t(`pc.seal.${k}.${s}`));
  return (
    <Stack gap="md" data-part-card={p.id}>
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div>
          <PartBadge status={status} />
          {conf && (
            <Text size="sm" c="dimmed" data-pc-conf>
              {t('pc.confBy', { name: conf.by.name, at: formatDateTime(conf.at) })}
            </Text>
          )}
          {p.legacy && !p.confs.length && (
            <Text size="sm" c="dimmed">
              {t('pc.status.legacy')}
            </Text>
          )}
        </div>
        <Text fw={600} className="tnum">{`× ${p.spec.qty}`}</Text>
      </Group>

      {p.override && overrideOf(p) && (
        <Alert color="orange" icon={<IconUserX size={18} />} title={t('pc.overrideTitle')} data-pc-override-note>
          {p.override.reason} — {p.override.by.name}, {formatDateTime(p.override.at)}
        </Alert>
      )}
      {p.refusal?.ver === p.ver && (
        <Alert color="red" icon={<IconCircleX size={18} />} title={t('pc.refusedBy', { name: p.refusal.by.name })}>
          {p.refusal.reason || p.refusal.code}
        </Alert>
      )}
      {p.correction?.ver === p.ver && (
        <Alert color="red" icon={<IconPencil size={18} />} title={t('pc.correctedBy', { name: p.correction.by.name })}>
          {p.correction.note}
        </Alert>
      )}
      {issues.filter((x) => !['rejected', 'correction'].includes(x)).length > 0 && (
        <Alert color="red" icon={<IconAlertTriangle size={18} />} title={t('pc.mismatch')} data-pc-issues>
          {issues.filter((x) => !['rejected', 'correction'].includes(x)).map((x) => t(`pc.issue.${x}`)).join(' · ')}
        </Alert>
      )}
      {(hints ?? []).map((h) => (
        <Alert key={h.part} color="yellow" icon={<IconHistory size={18} />} title={t(h.kind === 'issue' ? 'pc.hintIssue' : 'pc.hintNumber')} data-pc-hint>
          {[h.name, h.pn, t(h.car === 'same' ? 'pc.hintSame' : 'pc.hintModel'), ...(h.causes ?? []).map((x) => t(`pc.cause.${x}`)), formatDateTime(h.at)].filter(Boolean).join(' · ')}
        </Alert>
      ))}

      {toTake && (
        <Button leftSection={<IconArrowsExchange size={18} />} loading={busy} data-pc-take
          onClick={() => run(async () => {
            if (item) {
              const back = await takeWords(p);
              undoToast(t('pc.taken', { name: p.spec.name }), t('common.undo'), () => void back());
            } else {
              await takePart(p);
              haptic('success');
            }
          })}
        >
          {t(item ? 'pc.take' : 'pc.toJob', { name: p.spec.name })}
        </Button>
      )}
      {!item && !toTake && !p.off && (
        <Button leftSection={<IconPlus size={18} />} loading={busy} onClick={() => run(async () => (await takePart(p), haptic('success')))} data-pc-tojob>
          {t('pc.toJob', { name: p.spec.name })}
        </Button>
      )}

      <SegmentedControl fullWidth value={tab} onChange={(v) => setTab(v as typeof tab)} data={(['now', 'compare', 'history'] as const).map((v) => ({ value: v, label: t(`pc.tab.${v}`) }))} />

      {tab === 'now' && (
        <>
          <div className="ios-group pc-seals" data-pc-seals>
            {([
              ['known', pct && pct.total ? mark(pct.done >= pct.total ? true : undefined, `${pct.pct} %`) : mark(p.checkedBy ? true : undefined, t(p.checkedBy ? 'pc.known.clear' : 'pc.known.unseen'))],
              ['mechanic', mark(conf ? true : p.refusal?.ver === p.ver ? false : undefined, t(conf ? 'pc.said.yes' : p.refusal?.ver === p.ver ? 'pc.said.no' : 'pc.said.none'))],
              ['oem', seal(oemSeal(p), 'oem')],
              ['vin', seal(vinSeal(p), 'vin')],
              ['got', mark(p.check?.ok, t(p.check ? (p.check.ok ? 'pc.got.ok' : 'pc.got.bad') : got ? 'pc.got.wait' : 'pc.got.none'))],
            ] as [string, ReactNode][]).map(([k, v]) => (
              <div key={k} className="pc-seal-row" data-pc-seal={k}>
                <span>{t(`pc.seal.${k}Name`)}</span>
                {v}
              </div>
            ))}
          </div>
          <div className="ios-group pc-facts">
            <Fact label={t('pc.first')}>
              «{p.first.text}» — {p.first.by.name}, {formatDateTime(p.first.at)}
              {p.first.english && <> · {p.first.english}</>}
            </Fact>
            {Object.values(p.spec.attrs ?? {}).length > 0 && <Fact label={t('pc.details')}>{Object.values(p.spec.attrs ?? {}).join(' · ')}</Fact>}
            <Fact label={t('pc.number')}>{p.spec.pn ?? t('pc.noNumber')}</Fact>
            {p.checkNote && <Fact label={t('pc.note')}><AiMark size={14} /> {p.checkNote}</Fact>}
            {openNeeds(p).length > 0 && <Fact label={t('pc.toClarify')}>{openNeeds(p).map((q) => q.label).join(' · ')}</Fact>}
            {!!stops.length && <Fact label={t('pc.stops')}><span data-pc-stops>{stops.map((s) => t(`pc.stop.${s}`)).join(' · ')}</span></Fact>}
          </div>
        </>
      )}
      {tab === 'compare' && <Compare p={p} lang={lang} onPhoto={(id) => setView(photos.indexOf(id))} />}
      {tab === 'history' && <Story p={p} />}

      <div className="pc-photos" data-pc-photos>
        {photos.length ? photos.map((id, i) => <MediaImage key={id} id={id} w={84} h={84} radius="12px" onClick={() => setView(i)} />) : <Text c="dimmed" size="sm">{t('pc.noPhoto')}</Text>}
      </div>

      {pane === 'none' && (
        <div className="pc-actions">
          <Button variant="default" leftSection={<IconCamera size={18} />} onClick={() => setPane('proof')} data-pc-do="proof">{t('pc.do.photo')}</Button>
          {p.spec.pn && !p.off && <Button variant="default" leftSection={<IconShieldCheck size={18} />} onClick={() => setPane('oem')} data-pc-do="oem">{t('pc.do.oem')}</Button>}
          {(p.buy === 'none' || !!stops.length) && !conf && !p.off && <Button variant="default" leftSection={<IconHelpCircle size={18} />} onClick={() => setPane('questions')} data-pc-do="questions">{t('pc.do.question')}</Button>}
          {p.buy !== 'none' && p.buy !== 'returned' && !p.installed && <Button variant="default" leftSection={<IconPackageImport size={18} />} onClick={() => setPane('receive')} data-pc-do="receive">{t('pc.do.receive')}</Button>}
          {p.buy !== 'none' && <Button variant="default" leftSection={<IconArrowsExchange size={18} />} onClick={() => setPane('supersede')} data-pc-do="supersede">{t('pc.do.supersede')}</Button>}
          {(p.dispute?.open || disputable(p)) && <Button variant="light" color="red" leftSection={<IconSearch size={18} />} onClick={() => setPane('dispute')} data-pc-do="dispute">{t(p.dispute?.open ? 'pc.do.close' : 'pc.do.dispute')}</Button>}
          <Button variant="default" leftSection={<IconFileText size={18} />} disabled={busy} onClick={() => void run(() => showReport(b, [p], t('pc.report')))} data-pc-do="report">{t('pc.report')}</Button>
          <Button variant="default" leftSection={<IconSend size={18} />} disabled={busy} data-pc-do="share"
            onClick={() => run(async () => {
              const f = await partsReportPdf(b.order.id, [p.id]);
              const file = new File([f.blob], f.filename, { type: 'application/pdf' });
              if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => undefined);
              else await openPdf(f);
            })}
          >
            {t('common.share')}
          </Button>
          {(p.buy === 'none' || !!stops.length) && !conf && !p.off && !overrideOf(p) && <Button variant="subtle" color="orange" style={{ gridColumn: '1 / -1' }} leftSection={<IconUserX size={18} />} onClick={() => setPane('override')} data-pc-do="override">{t('pc.do.override')}</Button>}
        </div>
      )}
      {pane === 'proof' && <ProofPane p={p} busy={busy} run={run} onDone={done} />}
      {pane === 'oem' && <OemPane p={p} busy={busy} onAct={act} onClose={done} />}
      {pane === 'questions' && <QuestionPane p={p} busy={busy} onAct={act} onClose={done} />}
      {pane === 'receive' && <ReceivePane p={p} busy={busy} run={run} onDone={done} />}
      {pane === 'dispute' && <DisputePane p={p} busy={busy} onAct={act} onClose={done} />}
      {pane === 'override' && <WordPane title={t('pc.overrideTitle')} hint={t('pc.overrideHint')} label={t('pc.reason')} go={t('pc.overrideGo')} busy={busy} color="orange" onGo={(reason) => act({ do: 'override', reason })} onClose={done} name="override" />}
      {pane === 'supersede' && <SupersedePane p={p} busy={busy} onAct={act} onClose={done} />}
      {view !== undefined && <PhotoViewer items={photos.map((id) => ({ id, title: p.spec.name }))} index={view} onIndex={setView} onClose={() => setView(undefined)} />}
    </Stack>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pc-fact">
      <span className="pc-fact-label">{label}</span>
      <span className="pc-fact-text">{children}</span>
    </div>
  );
}

/** Requested · confirmed · ordered · received · asked now: one under another, the difference in red; what is not on record is said so. */
function Compare({ p, lang, onPhoto }: { p: PartState; lang: 'ru' | 'en'; onPhoto: (id: string) => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const [ai, setAi] = useState<{ text: string; causes: { cause: string; events: string[] }[] }>();
  const causes = causesOf(p);
  const missing = missingOf(p);
  const nOf = (id: string) => p.events.find((e) => e.id === id)?.n;
  return (
    <Stack gap="md" data-pc-compare>
      <div className="ios-group">
        {compareRows(p).map((r) => (
          <div key={r.k} className="pc-compare" data-pc-row={r.k} data-differs={r.differs || undefined}>
            <span className="pc-fact-label">{t(`pc.compare.${r.k}`)}</span>
            {r.at || r.text ? (
              <>
                <span className="pc-compare-name">{[r.text, r.qty !== undefined ? `× ${r.qty}` : ''].filter(Boolean).join(' ')}</span>
                {r.pn && <span className="tnum">{r.pn}</span>}
                <span className="pc-compare-by">{[r.by, r.at && formatDateTime(r.at)].filter(Boolean).join(' · ')}</span>
                {r.photos.length > 0 && (
                  <span className="pc-photos">
                    {r.photos.slice(0, 5).map((x) => (
                      <MediaImage key={x.media} id={x.media} w={56} h={56} radius="8px" onClick={() => onPhoto(x.media)} />
                    ))}
                  </span>
                )}
              </>
            ) : (
              <span className="pc-compare-by">{t('pc.notRecorded')}</span>
            )}
          </div>
        ))}
      </div>
      {(causes.length > 0 || p.dispute?.closed) && (
        <div>
          <div className="group-title">{t(p.dispute?.closed ? 'pc.causesSet' : 'pc.causes')}</div>
          <div className="ios-group pc-facts" data-pc-causes>
            {p.dispute?.closed
              ? p.dispute.closed.causes.map((x) => <Fact key={x} label={x}>{t(`pc.cause.${x}`)}</Fact>)
              : causes.map((x) => (
                  <Fact key={x.cause} label={x.cause}>
                    {t(`pc.cause.${x.cause}`)}
                    {x.a && x.b ? `: ${x.a} → ${x.b}` : ''}
                    <span className="pc-compare-by"> · {x.events.map((id) => `№${nOf(id) ?? '?'}`).join(', ')}</span>
                  </Fact>
                ))}
            {p.dispute?.closed?.note && <Fact label={t('pc.note')}>{p.dispute.closed.note}</Fact>}
            {!!p.dispute?.closed?.lossFils && <Fact label={t('pc.loss')}>{formatAed(p.dispute.closed.lossFils, lang)}</Fact>}
          </div>
          <Text size="xs" c="dimmed" mt={6}>{t('pc.neutral')}</Text>
        </div>
      )}
      {missing.length > 0 && (
        <Text size="sm" c="dimmed" data-pc-missing>
          {t('pc.missing')}: {missing.map((m) => t(`pc.miss.${m}`)).join(' · ')}
        </Text>
      )}
      {ai ? (
        <div className="ios-group" style={{ padding: 14 }} data-pc-ai-story>
          <Text size="sm">
            <AiMark size={14} /> {ai.text}
          </Text>
          {ai.causes.map((x) => (
            <Text key={x.cause} size="sm" c="dimmed">
              {x.cause} — {t(`pc.cause.${x.cause}`)} · {x.events.map((id) => `№${nOf(id) ?? '?'}`).join(', ')}
            </Text>
          ))}
        </div>
      ) : (
        disputable(p) && (
          <Button variant="default" leftSection={<AiMark size={15} />} loading={busy} onClick={() => run(async () => setAi(await partStory(p.id)))}>
            {t('pc.aiStory')}
          </Button>
        )
      )}
    </Stack>
  );
}

function Story({ p }: { p: PartState }) {
  const { t } = useTranslation();
  const words = (e: PartEvent): string => {
    const d = e.d;
    const spec = d.spec ? [d.spec.name, d.spec.qty !== 1 ? `× ${d.spec.qty}` : '', d.spec.pn].filter(Boolean).join(' ') : '';
    const answers = d.answers ? Object.values(d.answers).map((a) => a.label).join(', ') : '';
    return [spec, answers, d.was && d.pn ? `${d.was} → ${d.pn}` : e.t === 'version' ? '' : d.pn && !spec ? d.pn : '', d.name && !spec ? d.name : '', d.boxPn ? `${t('pc.boxPn')} ${d.boxPn}` : '', d.partPn ? `${t('pc.partPn')} ${d.partPn}` : '', d.reason, d.note, d.code && e.t === 'gotcheck' ? t(`pc.wrong.${d.code}`) : '', d.source, d.to?.name].filter(Boolean).join(' · ');
  };
  return (
    <div className="ios-group pc-story" data-pc-story>
      {[...p.events].reverse().map((e) => (
        <div key={e.id} className="pc-event" data-event={e.t}>
          <span className="pc-event-head">
            <b>{t(`pc.event.${e.t}`, { defaultValue: e.t })}</b>
            {e.ver > 1 && <span className="pc-ver">v{e.ver}</span>}
          </span>
          {words(e) && <span className="pc-event-words">{words(e)}</span>}
          <span className="pc-compare-by tnum">
            №{e.n} · {e.who.name}{e.who.role ? `, ${e.who.role}` : ''}{e.who.via && e.who.via !== e.who.name ? ` · ${e.who.via}` : ''} · {formatDateTime(e.at)}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ---------- What the manager does ---------- */

type Act = (body: Record<string, unknown> & { do: string }) => void;
type Run = ReturnType<typeof useAction>['run'];

function Foot({ go, busy, off, color, onGo, onClose, name }: { go: string; busy: boolean; off?: boolean; color?: string; onGo: () => void; onClose: () => void; name: string }) {
  const { t } = useTranslation();
  return (
    <Group grow gap="xs">
      <Button variant="default" onClick={onClose}>{t('common.cancel')}</Button>
      <Button color={color} loading={busy} disabled={off} onClick={onGo} data-pc-go={name}>{go}</Button>
    </Group>
  );
}

function WordPane({ title, hint, label, go, busy, color, onGo, onClose, name }: { title: string; hint?: string; label: string; go: string; busy: boolean; color?: string; onGo: (text: string) => void; onClose: () => void; name: string }) {
  const [text, setText] = useState('');
  return (
    <Stack gap="sm" className="ios-group" p="md">
      <Text fw={600}>{title}</Text>
      {hint && <Text size="sm" c="dimmed">{hint}</Text>}
      <Textarea autosize minRows={2} label={label} value={text} onChange={(e) => setText(e.currentTarget.value)} data-pc-field={name} />
      <Foot go={go} busy={busy} color={color} off={text.trim().length < 3} onGo={() => onGo(text.trim())} onClose={onClose} name={name} />
    </Stack>
  );
}

function OemPane({ p, busy, onAct, onClose }: { p: PartState; busy: boolean; onAct: Act; onClose: () => void }) {
  const { t } = useTranslation();
  const [source, setSource] = useState('');
  const [vin, setVin] = useState(!!p.spec.car.vin);
  const say = (ok: boolean) => onAct({ do: 'oem', pn: p.spec.pn, ok, source, vin: vin && !!p.spec.car.vin });
  return (
    <Stack gap="sm" className="ios-group" p="md" data-pc-oem>
      <Text fw={600} className="tnum">{p.spec.pn}</Text>
      <TextInput label={t('pc.source')} placeholder={t('pc.sourceHint')} value={source} onChange={(e) => setSource(e.currentTarget.value)} data-pc-field="source" />
      {p.spec.car.vin ? <Checkbox label={t('pc.vinToo', { vin: p.spec.car.vin })} checked={vin} onChange={(e) => setVin(e.currentTarget.checked)} /> : <Text size="sm" c="dimmed">{t('pc.noVin')}</Text>}
      <Group grow gap="xs">
        <Button variant="light" color="red" disabled={busy || source.trim().length < 2} onClick={() => say(false)} data-pc-go="oem-bad">{t('pc.oemBad')}</Button>
        <Button color="green" loading={busy} disabled={source.trim().length < 2} onClick={() => say(true)} data-pc-go="oem">{t('pc.oemOk')}</Button>
      </Group>
      <Button variant="subtle" color="gray" onClick={onClose}>{t('common.cancel')}</Button>
    </Stack>
  );
}

/** A question of the manager's own; those there already stay. */
function QuestionPane({ p, busy, onAct, onClose }: { p: PartState; busy: boolean; onAct: Act; onClose: () => void }) {
  const { t } = useTranslation();
  const [label, setLabel] = useState('');
  const [options, setOptions] = useState('');
  const picks = options.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  const q: Partial<PartQuestion> = { k: `m${p.events.length}`, label: label.trim(), kind: picks.length > 1 ? 'pick' : 'text', role: 'spec', need: true };
  return (
    <Stack gap="sm" className="ios-group" p="md">
      <TextInput label={t('pc.question')} value={label} onChange={(e) => setLabel(e.currentTarget.value)} data-pc-field="question" />
      <TextInput label={t('pc.options')} placeholder="ROUND, FLAT" value={options} onChange={(e) => setOptions(e.currentTarget.value)} data-pc-field="options" />
      <Foot go={t('common.add')} busy={busy} off={label.trim().length < 3} onGo={() => onAct({ do: 'questions', questions: [...p.questions, { ...q, ...(picks.length > 1 ? { options: picks.map((x) => ({ label: x })) } : {}) }] })} onClose={onClose} name="questions" />
    </Stack>
  );
}

function ProofPane({ p, busy, run, onDone }: { p: PartState; busy: boolean; run: Run; onDone: () => void }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<EvidenceKind>('old');
  return (
    <Stack gap="sm" className="ios-group" p="md">
      <div className="chip-row wrap">
        {(['old', 'place', 'damage', 'diagram', 'catalogue', 'sample', 'document'] as const).map((k) => (
          <button key={k} type="button" className="chip" data-active={kind === k || undefined} onClick={() => setKind(k)}>{t(`pc.kind.${k}`)}</button>
        ))}
      </div>
      <Group grow gap="xs">
        <CaptureButton camera onFiles={(files) => void run(async () => (await addProof(p, files, kind), haptic('success'), onDone()))} disabled={busy}>{t('pc.shoot')}</CaptureButton>
        <CaptureButton camera={false} multiple onFiles={(files) => void run(async () => (await addProof(p, files, kind), haptic('success'), onDone()))} disabled={busy}>{t('pc.gallery')}</CaptureButton>
      </Group>
      <Button variant="subtle" color="gray" onClick={onDone}>{t('common.cancel')}</Button>
    </Stack>
  );
}

/** A part that came: its box, its label, the part itself — the numbers read off the photo and put right by hand, then the mechanic looks. */
function ReceivePane({ p, busy, run, onDone }: { p: PartState; busy: boolean; run: Run; onDone: () => void }) {
  const { t } = useTranslation();
  const [boxPn, setBox] = useState('');
  const [partPn, setPart] = useState('');
  const [packed, setPacked] = useState<'same' | 'other' | 'none'>('same');
  const [note, setNote] = useState('');
  const [shots, setShots] = useState<{ file: File; kind: EvidenceKind; url: string }[]>([]);
  const [reading, setReading] = useState(false);
  const add = (kind: EvidenceKind) => (files: File[]) => {
    setShots((s) => [...s, ...files.map((file) => ({ file, kind, url: URL.createObjectURL(file) }))]);
    if (kind === 'compare' || !files[0]) return;
    setReading(true);
    void readPartLabel(files[0])
      .then((r) => {
        const pn = r?.partNumber;
        if (pn && kind === 'part') setPart((x) => x || pn);
        else if (pn) setBox((x) => x || pn);
      })
      .finally(() => setReading(false));
  };
  const save = () =>
    run(async () => {
      const media = await addPartPhotos(p.orderId, shots.map((s) => s.file));
      await partDo({ do: 'receive', part: p.id, boxPn: boxPn.trim() || undefined, partPn: partPn.trim() || undefined, packed, note: note.trim() || undefined, media, kinds: Object.fromEntries(media.map((id, i) => [id, shots[i].kind])) });
      haptic('success');
      onDone();
    });
  const order = p.orders.filter((o) => !o.off).at(-1);
  const wanted = order?.pn ?? p.spec.pn;
  const key = (s?: string) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const differs = !!wanted && [boxPn, partPn].some((x) => key(x) && key(x) !== key(wanted));
  return (
    <Stack gap="sm" className="ios-group" p="md" data-pc-receive>
      {wanted && <Text size="sm" className="tnum">{t('pc.compare.ordered')}: {wanted}</Text>}
      <div className="pc-actions">
        {(['box', 'label', 'part', 'compare'] as const).map((k) => (
          <CaptureButton key={k} camera variant="default" onFiles={add(k)} disabled={busy}>{t(`pc.kind.${k}`)}</CaptureButton>
        ))}
      </div>
      {shots.length > 0 && <div className="pc-photos">{shots.map((s) => <img key={s.url} src={s.url} alt={t(`pc.kind.${s.kind}`)} width={64} height={64} style={{ objectFit: 'cover', borderRadius: 10 }} />)}</div>}
      <TextInput label={t('pc.boxPn')} value={boxPn} onChange={(e) => setBox(e.currentTarget.value)} rightSection={reading ? <AiMark size={15} /> : undefined} data-pc-field="boxPn" />
      <TextInput label={t('pc.partPn')} value={partPn} onChange={(e) => setPart(e.currentTarget.value)} data-pc-field="partPn" />
      <SegmentedControl value={packed} onChange={(v) => setPacked(v as typeof packed)} data={(['same', 'other', 'none'] as const).map((v) => ({ value: v, label: t(`pc.packed.${v}`) }))} />
      {differs && <Alert color="red" icon={<IconAlertTriangle size={18} />} title={t('pc.issue.got_differs')} data-pc-differs>{t('pc.differs', { a: wanted, b: [boxPn, partPn].filter((x) => key(x) && key(x) !== key(wanted)).join(', ') })}</Alert>}
      <Textarea autosize minRows={1} label={t('pc.note')} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
      <Text size="sm" c="dimmed">{t('pc.boxNotProof')}</Text>
      <Foot go={t('pc.receiveGo')} busy={busy} onGo={save} onClose={onDone} name="receive" />
    </Stack>
  );
}

function SupersedePane({ p, busy, onAct, onClose }: { p: PartState; busy: boolean; onAct: Act; onClose: () => void }) {
  const { t } = useTranslation();
  const [from, setFrom] = useState(p.spec.pn ?? '');
  const [to, setTo] = useState(gotPn(lastGot(p)) ?? '');
  const [source, setSource] = useState('');
  return (
    <Stack gap="sm" className="ios-group" p="md">
      <Text size="sm" c="dimmed">{t('pc.supersedeHint')}</Text>
      <TextInput label={t('pc.from')} value={from} onChange={(e) => setFrom(e.currentTarget.value)} />
      <TextInput label={t('pc.to')} value={to} onChange={(e) => setTo(e.currentTarget.value)} />
      <TextInput label={t('pc.source')} placeholder={t('pc.sourceHint')} value={source} onChange={(e) => setSource(e.currentTarget.value)} />
      <Foot go={t('common.save')} busy={busy} off={!from.trim() || !to.trim() || source.trim().length < 2} onGo={() => onAct({ do: 'supersede', from, to, source })} onClose={onClose} name="supersede" />
    </Stack>
  );
}

function DisputePane({ p, busy, onAct, onClose }: { p: PartState; busy: boolean; onAct: Act; onClose: () => void }) {
  const { t } = useTranslation();
  const found = useMemo(() => causesOf(p).map((c) => c.cause), [p]);
  const [causes, setCauses] = useState<DisputeCause[]>(found);
  const [note, setNote] = useState('');
  const [loss, setLoss] = useState<number | string>('');
  const [minutes, setMinutes] = useState<number | string>('');
  if (!p.dispute?.open) return <WordPane title={t('pc.do.dispute')} label={t('pc.note')} go={t('pc.disputeGo')} busy={busy} color="red" onGo={(text) => onAct({ do: 'dispute', note: text })} onClose={onClose} name="dispute" />;
  return (
    <Stack gap="sm" className="ios-group" p="md" data-pc-dispute>
      <Text size="sm" c="dimmed">{t('pc.neutral')}</Text>
      {DISPUTE_CAUSES.map((c) => (
        <Checkbox key={c} label={t(`pc.cause.${c}`)} checked={causes.includes(c)} onChange={(e) => setCauses(e.currentTarget.checked ? [...causes, c] : causes.filter((x) => x !== c))} data-pc-cause={c} />
      ))}
      <Group grow gap="xs">
        <NumberInput label={t('pc.lossAed')} min={0} decimalScale={2} value={loss} onChange={setLoss} hideControls />
        <NumberInput label={t('pc.lostMin')} min={0} value={minutes} onChange={setMinutes} hideControls />
      </Group>
      <Textarea autosize minRows={1} label={t('pc.note')} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
      <Foot go={t('pc.closeGo')} busy={busy} off={!causes.length} onGo={() => onAct({ do: 'disputeClose', causes, note, lossFils: Math.round(Number(loss || 0) * 100), minutes: Number(minutes || 0) })} onClose={onClose} name="disputeClose" />
    </Stack>
  );
}
