import { ActionIcon, Button, Group, Stack, Text } from '@mantine/core';
import { IconMessageCheck, IconMessageQuestion, IconX } from '@tabler/icons-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiTime } from '../../domain/dates';
import { NBSP } from '../../domain/nbsp';
import type { Customer } from '../../domain/types';
import { waDigits } from '../../domain/whatsapp';
import { acceptCustomerAnswer, customerAnswerOf, dismissCustomerAnswer, undoCustomerAnswer, unseeAnswer, whichCarRequest, type AnswerChoice, type AnswerProposal } from '../../services/customerReply';
import { keepAnswerShot } from '../../services/waShot';
import { onWaEvent } from '../../services/whatsapp';
import { ListRow, Money, undoToast } from '../../ui/components';
import { AiMark } from '../ai/Ai';
import { haptic } from '../../ui/haptics';
import { openRoute } from '../../ui/openRoute';
import { useAction, usePhone } from '../../ui/hooks';
import { SendDialog, type SendRequest } from '../../ui/SendDialog';

/**
 * «Клиент: «ok, go ahead» → Согласовать» (audit 27/11): while the job waits for the customer, their newest WhatsApp words
 * after the quote, read by the rules (services/customerReply.ts) — a proposal; the manager's tap records it (with the words
 * and their time, and «Отменить» — v1.110, Н5), × — not this message. Read when the job opens, when the customer writes, and
 * every minute.
 *
 * v1.110 (the calm-decisions audit, D2): his words fit several of his cars — «ok» — за какую машину?: the cars to tap, «Обе», or
 * the question to him, in the usual send sheet.
 */
export function CustomerAnswerRow({ orderId, phone, marked }: { orderId: string; phone?: string; /** The job's lines have their state marks: the words start after that column too. */ marked?: boolean }) {
  const { t } = useTranslation();
  const small = usePhone();
  const { run, busy } = useAction({ exclusive: true });
  const undo = useAction();
  const [p, setP] = useState<AnswerProposal>();
  const [again, setAgain] = useState(0);
  const [ask, setAsk] = useState<{ customer: Customer; request: SendRequest | null }>();
  useEffect(() => {
    let alive = true;
    const read = () => void customerAnswerOf(orderId).then((x) => alive && setP(x));
    read();
    const every = window.setInterval(read, 60_000);
    const digits = waDigits(phone);
    const off = onWaEvent((ev) => {
      if (ev.t === 'msg' && !ev.msg.me && digits && ev.chat?.phone === digits) window.setTimeout(read, 1500);
    });
    return () => {
      alive = false;
      window.clearInterval(every);
      off();
    };
  }, [orderId, phone, again]);
  const reread = () => setAgain((n) => n + 1);
  // (it stays while it slides away: his next words may take the row off meanwhile)
  const sheet = ask && (
    <SendDialog customer={ask.customer} request={ask.request} onClose={() => (setAsk({ ...ask, request: null }), reread())} />
  );
  // (one shape with the row and without it: the sheet open is the same sheet)
  if (!p)
    return (
      <>
        {null}
        {sheet}
      </>
    );
  const what =
    p.answer.kind === 'all'
      ? t('answer.all')
      : p.answer.kind === 'none'
        ? t('answer.none')
        : p.answer.kind === 'option'
          ? // v1.45.1: every group went — his number is a group's
            t(p.groupId ? 'lg.answer' : 'answer.option', { n: p.answer.option })
          : t('answer.some', { agree: p.agree.length, refuse: p.refuse.length });
  const carOf = (w: AnswerChoice) => {
    // (the plate is one thing: it goes to the next line whole)
    const label = [w.job.car, w.job.plate.replace(/ /g, NBSP)].filter(Boolean).join(' · ');
    // Two jobs of one car: told apart by the job's number.
    const twin = !label || p.which!.some((x) => x !== w && x.job.car === w.job.car && x.job.plate === w.job.plate);
    return [label, twin ? t('answer.jobNo', { number: w.job.number }) : ''].filter(Boolean).join(' · ');
  };
  const accept = (picked?: AnswerChoice[]) =>
    run(async () => {
      // (the job changed since it was read — said so, and read again)
      const u = await acceptCustomerAnswer(p, picked).catch((e) => {
        reread();
        throw e;
      });
      haptic('success');
      setP(undefined);
      // v1.131 (№153): the chat at his answer, photographed by itself — kept with the job; nothing waits for it
      void keepAnswerShot(u).catch(() => undefined);
      undoToast(t('answer.saved', { what: picked ? `${what} · ${picked.map((w) => w.job.car || carOf(w)).join(', ')}` : what }), t('common.undo'), () =>
        void undo.run(async () => {
          await undoCustomerAnswer(u);
          reread();
        }),
      );
    });
  const dismiss = () =>
    run(async () => {
      const seen = await dismissCustomerAnswer([orderId, ...(p.which ?? []).map((w) => w.orderId)], p.msgId, p.by);
      setP(undefined);
      undoToast(t('today.dismissed'), t('common.undo'), () =>
        void undo.run(async () => {
          await unseeAnswer(p.msgId, seen);
          reread();
        }),
      );
    });
  const askHim = () =>
    run(async () => {
      const r = await whichCarRequest(p);
      if (r) setAsk({ customer: r.customer, request: { text: r.text, template: r.template, lang: r.lang, orderId: r.orderId } });
    });
  const none = p.answer.kind === 'none';
  const time = dubaiTime(new Date(p.at).toISOString());
  const marks = (
    <>
      {/* v1.49 (AI audit Н6): read by the garage's AI — its mark; a voice message — written down */}
      {p.by === 'ai' && (
        <>
          <AiMark size={15} />{' '}
        </>
      )}
      {p.voice ? '🎤 ' : ''}«{p.text}»
    </>
  );
  const cross = (
    <ActionIcon variant="subtle" color="gray" size={36} radius="xl" aria-label={t('today.notNeeded')} data-answer-dismiss onClick={dismiss}>
      <IconX size={16} />
    </ActionIcon>
  );
  const lead = (icon: ReactNode) =>
    small ? (
      <span className="line-state-left" data-marked={marked || undefined}>
        {icon}
      </span>
    ) : (
      icon
    );
  if (p.which)
    return (
      <>
        <ListRow
          left={lead(<IconMessageQuestion size={20} stroke={1.9} color="var(--mantine-color-orange-6)" aria-hidden />)}
          title={
            <Text span inherit data-customer-answer="which" data-answer-by={p.by}>
              {marks} — {t('answer.which')}
            </Text>
          }
          subtitle={[time, what, p.askedAt ? t('answer.asked', { time: dubaiTime(new Date(p.askedAt).toISOString()) }) : ''].filter(Boolean).join(' · ')}
          right={cross}
          below={
            <Stack gap={8}>
              {p.which.map((w) => (
                // (the sum goes under a long name on a narrow phone — nothing is cut)
                <button key={w.orderId} type="button" className="chip" disabled={busy} onClick={() => (w.blank ? openRoute(`/orders/${w.orderId}`) : accept([w]))} data-answer-car={w.orderId} data-answer-blank={w.blank} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '2px 12px', width: '100%', minHeight: 44, borderRadius: 14, whiteSpace: 'normal', textAlign: 'start' }}>
                  <span style={{ minWidth: 0 }}>{carOf(w)}</span>
                  {w.job.sumFils > 0 && (
                    <span style={{ whiteSpace: 'nowrap' }}>
                      <Money fils={w.job.sumFils} bare />
                    </span>
                  )}
                </button>
              ))}
              <Group gap={8}>
                {p.which.length > 1 && !p.which.some((w) => w.blank) && (
                  <Button size="compact-md" variant="light" color={none ? 'red' : 'green'} disabled={busy} onClick={() => accept(p.which)} data-answer-every>
                    {p.which.length === 2 ? t('answer.both') : t('answer.every', { n: p.which.length })}
                  </Button>
                )}
                {!p.askedAt && (
                  <Button size="compact-md" variant="light" color="gray" disabled={busy} onClick={askHim} data-answer-ask>
                    {t('answer.ask')}
                  </Button>
                )}
              </Group>
            </Stack>
          }
        />
        {sheet}
      </>
    );
  const yes = (
    <Button size="compact-md" variant="light" color={none ? 'red' : 'green'} disabled={busy} onClick={() => accept()}>
      {none ? t('answer.refuse') : p.answer.kind === 'all' ? t('answer.agree') : t('answer.record', { what })}
    </Button>
  );
  return (
    <>
      <ListRow
        left={lead(<IconMessageCheck size={20} stroke={1.9} color="var(--mantine-color-green-6)" aria-hidden />)}
        title={
          <Text span inherit data-customer-answer={p.answer.kind} data-answer-by={p.by}>
            {marks}
          </Text>
        }
        subtitle={`${time} · ${what}`}
        // (v1.123, a phone: the button under the words, as in the row above — beside them it left the quote a third of the line)
        right={
          small ? (
            cross
          ) : (
            <>
              {yes}
              {cross}
            </>
          )
        }
        below={small ? <div>{yes}</div> : undefined}
      />
      {sheet}
    </>
  );
}
