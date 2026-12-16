import { Button, Modal, Stack, Text } from '@mantine/core';
import { IconTool } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LABOUR_CLASSES, LABOUR_GROUPS, LABOUR_RULES, LABOUR_WORKS, ownRow, type LabourRates, type LabourRow, type LabourWork, type LearntRates } from '../../domain/labourRates';
import { learntOf } from '../../domain/labourLearn';
import type { Settings } from '../../domain/types';
import { learntNow, saveLabourRates } from '../../services/labourLine';
import { List, ListRow, MoneyInput, Section, Tip, undoToast } from '../../ui/components';
import { useAction } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { FollowUpsSection } from './FollowUps';

/*
 * Settings → Labour (v1.66, the owner 10/12: «разработать прайс лист оплаты труда за что сколько… и умную вставку цен в оплаты
 * труда»): the garage's labour price list (domain/labourRates.ts — read off its own jobs and invoices), by group: each work's
 * price for a sedan · an SUV, pickup or van · a truck or bus · a premium car (v1.85). A tap — the owner's own price (with «Отменить»);
 * the app's labour charge on the open jobs follows it (services/labourLine.ts `saveLabourRates`). v1.85: a price the garage's newest
 * jobs moved by themselves (domain/labourLearn.ts) — in its place, the jobs it is from under the work's name.
 */

/** «150», «1,200», «62.50» — the list's figures are whole dirhams mostly. */
const aed = (fils: number) => (fils % 100 ? (fils / 100).toFixed(2) : (fils / 100).toLocaleString('en-US'));

/** A work's prices as the app counts them: the owner's, else the newest jobs' over the list's. */
const ratesOf = (w: LabourWork, own: LabourRates, learnt?: LearntRates): LabourRow => {
  const mine = ownRow(own[w.id]);
  if (mine) return mine;
  const said = learntOf(learnt, w.id);
  return w.rates.map((r, k) => said[k]?.fils ?? r) as LabourRow;
};
const same = (a: LabourRow, b: LabourRow) => a.every((x, k) => x === b[k]);

/** The three prices in columns (the kinds of car), the owner's in the accent. */
function Cols({ values, own, learnt }: { values: LabourRow | string[]; own?: boolean; /** The prices the newest jobs put. */ learnt?: boolean[] }) {
  return (
    <span className="lr-cols" data-own={own || undefined}>
      {values.map((v, k) => (
        <span key={k} data-learnt={learnt?.[k] || undefined}>
          {typeof v === 'number' ? (v ? aed(v) : '—') : v}
        </span>
      ))}
    </span>
  );
}

export function LabourTab({ s }: { s: Settings }) {
  const { t } = useTranslation();
  const own = s.labourRates ?? {};
  const [editing, setEditing] = useState<LabourWork | null>(null);
  const [learnt, setLearnt] = useState<LearntRates>({});
  useEffect(() => {
    let live = true;
    void learntNow().then((x) => live && setLearnt(x), () => undefined);
    return () => {
      live = false;
    };
  }, [s.labourRates]);
  const heads = LABOUR_CLASSES.map((c) => t(`labourList.short.${c}`));
  return (
    <Stack gap={0}>
      <Tip icon={IconTool} color="gray" title={t('labourList.tipTitle')}>
        {t('labourList.tip')}
      </Tip>
      {/* v1.76: the services the parts bring by themselves — an alignment, the discs' skimming, the AC's gas. */}
      <FollowUpsSection s={s} />
      {LABOUR_GROUPS.map((g) => {
        const works = LABOUR_WORKS.filter((w) => w.group === g && !w.hidden);
        if (!works.length) return null;
        return (
          <Section key={g} title={t(`labourList.group.${g}`)} action={<Cols values={heads} />}>
            <List>
              {works.map((w) => {
                const mine = !!own[w.id];
                // v1.85: the jobs a price of it moved by itself is from.
                const said = mine ? [] : learntOf(learnt, w.id);
                const from = [...new Set(said.flatMap((x) => x?.jobs ?? []))].map((n) => `№${n}`);
                const pct = Math.round((w.more ?? LABOUR_RULES.more) * 100);
                const sub = [w.free && !mine ? t('labourList.free') : '', w.per === 'piece' && (w.max ?? 4) > 1 && !w.free ? t('labourList.next', { pct }) : '', w.set ? t('labourList.set', { n: w.set }) : '', mine ? t('labourList.own') : from.length ? t('labourList.learnt', { jobs: from.join(', ') }) : '']
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <ListRow
                    key={w.id}
                    title={t(`labourList.work.${w.id}`)}
                    subtitle={sub || undefined}
                    right={<Cols values={ratesOf(w, own, learnt)} own={mine} learnt={said.map(Boolean)} />}
                    onClick={() => setEditing(w)}
                  />
                );
              })}
            </List>
          </Section>
        );
      })}
      <SheetFor value={editing}>{(w, o) => <LabourSheet work={w} own={own} learnt={learnt} opened={o} onClose={() => setEditing(null)} />}</SheetFor>
    </Stack>
  );
}

function LabourSheet({ work, own, learnt, opened, onClose }: { work: LabourWork; own: LabourRates; learnt: LearntRates; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const name = t(`labourList.work.${work.id}`);
  const shown = ratesOf(work, own, learnt);
  const [v, setV] = useState<LabourRow>(() => [...shown]);
  const put = (k: number, fils: number | undefined) => setV((x) => x.map((y, n) => (n === k ? fils ?? 0 : y)) as LabourRow);
  /** Kept: the owner's prices with this work's (as the list's — none of its own). */
  const write = (next: LabourRow | undefined) => {
    // (as it was shown — nothing of his own typed: a price the newest jobs moved goes on moving)
    const back = !next || same(next, work.rates) || (!own[work.id] && same(next, shown));
    if (back && !own[work.id]) return onClose();
    return run(async () => {
      const was = { ...own };
      const rest = { ...own };
      delete rest[work.id];
      await saveLabourRates(next && !back ? { ...rest, [work.id]: next } : rest);
      onClose();
      undoToast(t(back ? 'labourList.back' : 'labourList.saved', { name }), t('common.undo'), () => void saveLabourRates(was));
    });
  };
  return (
    <Modal opened={opened} onClose={onClose} title={name}>
      <Stack gap="sm">
        {LABOUR_CLASSES.map((c, k) => (
          <MoneyInput key={c} label={t(`labourList.cls.${c}`)} value={v[k] || undefined} onChange={(f) => put(k, f)} />
        ))}
        {work.per === 'piece' && (work.max ?? 4) > 1 && (
          <Text size="sm" c="dimmed">
            {t('labourList.next', { pct: Math.round((work.more ?? LABOUR_RULES.more) * 100) })}
          </Text>
        )}
        <Button size="md" onClick={() => write(v)}>
          {t('common.save')}
        </Button>
        {!!own[work.id] && (
          <Button variant="subtle" color="gray" onClick={() => write(undefined)}>
            {t('labourList.reset')} · {work.rates.map(aed).join(' · ')}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}
