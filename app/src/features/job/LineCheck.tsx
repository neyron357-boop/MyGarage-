import { Button, Loader, Modal, Stack, Text } from '@mantine/core';
import { IconAlertTriangle, IconCopy } from '@tabler/icons-react';
import { useEffect, useMemo, useReducer } from 'react';
import { useTranslation } from 'react-i18next';
import { liveLines } from '../../domain/flow';
import { activeInvoice } from '../../domain/invoice';
import { itemTitle } from '../../domain/items';
import { detailInName, tidyDetail } from '../../domain/lineDetail';
import { aiIssuesOf, checkInput, keepOne, openIssues, ruleIssues, type LineIssue } from '../../domain/lineCheck';
import { orderLocked } from '../../domain/orderLock';
import { qtyShort } from '../../domain/sides';
import type { Lang, OrderItem } from '../../domain/types';
import { removeLines, setLineQty } from '../../services/flow';
import { withUndo } from '../../services/jobUndo';
import { askLineCheck, lineCheckAnswer, lineCheckBusy, lineCheckOk, lineCheckWanted, onLineCheck, undoLineCheckOk } from '../../services/lineCheck';
import type { OrderBundle } from '../../services/orders';
import { undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { AiMark } from '../ai/Ai';
import { QtyCheckList } from './QtyCheck';

/*
 * The job's lines looked at before the customer sees them (v1.106, the owner's note №105: «чтобы ИИ находил дубли и ошибки в позициях…
 * не логичность… отправил смету с передними амортизаторами — один копия, другой оригинал… такое не должно быть»). What the app's rules
 * and the garage's AI found (domain/lineCheck.ts) — under the job's lines, and once more before the quote goes («Клиенту»: the sheet
 * waits for the AI's look, then goes on by itself when nothing is found). Each issue: what is wrong, what to do — take the other line
 * off, put the quantity, open the line — or «Всё верно».
 */

/** How long the lines stand still before the AI looks at them (a price typed after a price — one question, not one each). */
const QUIET_MS = 3500;

/** The job's issues now: the rules' at once, the AI's for these lines once it answered; asked by itself while the job can change. */
export function useLineCheck(b: OrderBundle | undefined) {
  const lang = useLang();
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => onLineCheck(bump), []);
  const live = !!b && b.order.stage !== 'closed' && b.order.stage !== 'cancelled' && !activeInvoice(b.invoices) && !orderLocked(b.order);
  const input = useMemo(() => (b && live ? checkInput(b.order, b.items, b.vehicle, lang) : undefined), [b, live, lang]);
  const rules = useMemo(() => (b && live ? ruleIssues(b.order, b.items) : []), [b, live]);
  const sig = input?.sig;
  useEffect(() => {
    if (!input || !lineCheckWanted(input)) return;
    const t = setTimeout(() => void askLineCheck(input, lang), QUIET_MS);
    return () => clearTimeout(t);
    // (asked again only when the lines are other lines)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  const raw = sig ? lineCheckAnswer(sig) : undefined;
  const ai = input && raw && raw !== 'failed' ? aiIssuesOf(raw, input, rules) : [];
  const issues = b ? openIssues([...rules, ...ai], b.order, b.items) : [];
  return {
    issues,
    /** The AI looks at these lines now. */
    checking: !!sig && lineCheckBusy(sig),
    /** The AI looked at these lines (or cannot): nothing more to wait for. */
    looked: !input || !lineCheckWanted(input),
    /** Asked now (at «Клиенту»: not waiting for the lines to stand still). */
    askNow: () => (input && lineCheckWanted(input) ? askLineCheck(input, lang) : Promise.resolve()),
  };
}

/**
 * A line's short words in the issue: its description (else the kind its name says — «…PADS ORIGINAL») when the lines of one issue
 * differ by it, else its name.
 */
function lineWord(i: OrderItem, all: OrderItem[], lang: Lang): string {
  const words = (x: OrderItem) => tidyDetail(x.detail) ?? tidyDetail(detailInName(x.titleEn || x.titleRu || '')?.detail);
  const d = words(i);
  const differ = new Set(all.map((x) => words(x) ?? '')).size > 1;
  return d && differ ? d : itemTitle(i, lang);
}

/** The issues, each with what to do. `onOpen` — the line's card (where it can be opened). */
export function LineCheckList({ b, issues, onOpen }: { b: OrderBundle; issues: LineIssue[]; onOpen?: (i: OrderItem) => void }) {
  const { t } = useTranslation();
  const lang = b.order.docLanguage ?? 'en';
  const ui = useLang();
  const q = (s: string) => (ui === 'ru' ? `«${s}»` : `“${s}”`);
  const { run, busy } = useAction();
  if (!issues.length) return null;
  const byId = new Map(b.items.map((i) => [i.id, i] as const));
  const drop = (ids: string[]) =>
    void run(async () => {
      const { done: removed, undo } = await withUndo(b.order.id, () => removeLines(ids));
      haptic('light');
      if (removed.length) undoToast(t('job.twin.removed', { count: removed.length }), t('common.undo'), () => void run(undo));
    });
  const ok = (x: LineIssue) =>
    void run(async () => {
      await lineCheckOk(b.order.id, x.key);
      haptic('light');
      undoToast(t('lineCheck.okDone'), t('common.undo'), () => void undoLineCheckOk(b.order.id, x.key));
    });
  return (
    <Stack gap={8} data-line-check>
      {issues.map((x) => {
        const lines = x.ids.map((id) => byId.get(id)).filter((i): i is OrderItem => !!i);
        if (!lines.length) return null;
        const names = [...new Set(lines.map((i) => itemTitle(i, lang)))];
        const text =
          x.text ??
          (x.kind === 'twice'
            ? t('lineCheck.twice', { name: names[0] })
            : x.kind === 'samePart'
              ? t('lineCheck.samePart', { names: lines.map((i) => `${q(itemTitle(i, lang))}${tidyDetail(i.detail) ? ` (${tidyDetail(i.detail)})` : ''}`).join(' · ') })
              : x.kind === 'kinds' && x.clash
                ? t('lineCheck.kinds', { name: names[0], a: x.clash.name, b: x.clash.detail })
                : names.join(' · '));
        // «Оставить …» — a line kept, the others (drafts) off
        const keeps = x.kind === 'samePart' || x.kind === 'twice' ? lines.filter((k) => keepOne(x, k.id, b.items).length > 0) : [];
        const twice = x.kind === 'twice';
        return (
          <div key={x.key} className="qty-warn line-check" data-line-issue={x.kind} data-issue-by={x.by}>
            {x.by === 'ai' ? <AiMark size={20} label={t('lineCheck.byAi')} /> : x.kind === 'twice' || x.kind === 'samePart' ? <IconCopy size={18} stroke={2} className="qty-warn-icon" aria-hidden /> : <IconAlertTriangle size={18} stroke={2} className="qty-warn-icon" aria-hidden />}
            <span className="qty-warn-text">
              <span data-line-issue-text>{text}</span>
            </span>
            <span className="qty-warn-buttons line-check-buttons">
              {twice && keeps.length > 0 && (
                <Button size="compact-md" color="orange" loading={busy} onClick={() => drop(keepOne(x, lines.find((k) => k.approvalState !== 'draft')?.id ?? lines[0].id, b.items))} data-issue-drop>
                  {t('job.twin.remove', { n: keepOne(x, lines.find((k) => k.approvalState !== 'draft')?.id ?? lines[0].id, b.items).length })}
                </Button>
              )}
              {!twice &&
                keeps.map((k) => (
                  <Button key={k.id} size="compact-md" color="orange" variant="light" loading={busy} onClick={() => drop(keepOne(x, k.id, b.items))} data-issue-keep={k.id} className="line-check-keep">
                    {t('lineCheck.keep', { what: lineWord(k, lines, lang) })}
                  </Button>
                ))}
              {x.qty !== undefined && (
                <Button size="compact-md" color="orange" loading={busy} onClick={() => void run(async () => (await setLineQty(lines[0].id, x.qty!), haptic('success')))} data-issue-qty>
                  ×{x.qty}
                </Button>
              )}
              {onOpen && lines.length === 1 && x.qty === undefined && (
                <Button size="compact-md" variant="light" color="gray" onClick={() => onOpen(lines[0])} data-issue-open>
                  {t('common.open')}
                </Button>
              )}
              <Button size="compact-md" variant="light" color="gray" loading={busy} onClick={() => ok(x)} data-issue-ok>
                {t('lineCheck.ok')}
              </Button>
            </span>
          </div>
        );
      })}
    </Stack>
  );
}

/**
 * Before the quote goes (and before «Готово»): the issues and the parts short of their names. The AI still looking — said, and the
 * sheet goes on by itself once it found nothing; the manager may go on at once.
 */
export function LinesCheckSheet({
  b,
  issues,
  checking,
  opened,
  onClose,
  onGo,
  goLabel,
  onOpen,
}: {
  b: OrderBundle;
  issues: LineIssue[];
  checking: boolean;
  opened: boolean;
  onClose: () => void;
  onGo: () => void;
  goLabel: string;
  onOpen?: (i: OrderItem) => void;
}) {
  const { t } = useTranslation();
  const lang = b.order.docLanguage ?? 'en';
  const short = liveLines(b.items).filter((i) => qtyShort(i));
  const left = issues.length + short.length;
  const go = () => {
    onClose();
    onGo();
  };
  // the AI looked and found nothing (and nothing else is to look at): on, by itself
  useEffect(() => {
    if (opened && !checking && !left) go();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, checking, left]);
  return (
    <Modal opened={opened} onClose={onClose} title={t('lineCheck.title')}>
      <Stack gap="md" data-lines-check-sheet>
        <LineCheckList b={b} issues={issues} onOpen={onOpen ? (i) => (onClose(), onOpen(i)) : undefined} />
        <QtyCheckList items={short} lang={lang} />
        {checking && (
          <Text size="sm" c="dimmed" className="line-check-busy" data-line-check-busy>
            <Loader size={14} color="gray" />
            {t('lineCheck.checking')}
          </Text>
        )}
        <Button fullWidth size="lg" variant={left || checking ? 'light' : 'filled'} onClick={go} data-lines-check-go>
          {checking && !left ? t('lineCheck.noWait', { label: goLabel }) : goLabel}
        </Button>
      </Stack>
    </Modal>
  );
}
