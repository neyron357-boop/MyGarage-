import { Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { IconBuildingCommunity, IconCar, IconFileDollar, IconFileInvoice, IconFileText, IconPaperclip, IconPlus, IconScreenshot, IconUser, type Icon } from '@tabler/icons-react';
import { garageSigner } from '../../domain/signature';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { formatPlate } from '../../domain/plates';
import { formatDate } from '../../domain/dates';
import { chatJobs, findJobs, type ChatJobs } from '../../services/chatJobs';
import { waShotCan } from '../../services/waShot';
import { invoicePdf, quotationPdf } from '../../services/documents';
import { activeInvoice } from '../../domain/invoice';
import { statusOf, syncStage } from '../../services/flow';
import type { OrderBundle } from '../../services/orders';
import { sendClientReport } from '../../services/waAuto';
import { askToSend } from '../../services/waConfirm';
import { blobBase64 } from '../../services/waOutbox';
import { partsRequestText } from '../../services/messages';
import { getSettings } from '../../services/settings';
import { liveLines } from '../../domain/flow';
import { List, ListRow, SearchField } from '../../ui/components';
import { LazySheet } from '../../ui/lazy';
import { StatementSheet } from '../money/Statement';
import { DeskMenu, type DeskMenuItem } from '../../ui/desk';
import { haptic } from '../../ui/haptics';
import { db } from '../../db/db';
import { useAction, useLang, useScreenLiveQuery } from '../../ui/hooks';
import { SendDialog, type SendRequest } from '../../ui/SendDialog';
import { jobDocs } from '../job/jobDocs';
import { StatusTag } from '../job/phase';
import { CustomerLineOf } from '../customers/CustomerLine';
import { QtyCheckSheet } from '../job/QtyCheck';

/*
 * A chat's «＋» (v0.80, the owner: «при нажатии должны открываться быстрые действия касательно этого клиента — быстро
 * отправить смету или инвойс, быстро создать новый заказ для этого клиента…»): photos and files as before, and for the
 * customer of the chat — the estimate and the invoice of each of their jobs (the job of the screen first), a new job for
 * them, their card, their statement when they owe. A document goes as the job's own buttons send it (the same message,
 * the same PDF, an estimate frozen only once it went). A company's own group gets no prices (v0.79): its visit's report.
 * A phone: a sheet; a PC: a menu at «＋».
 */

export interface QuickFor {
  /** The customer the chat is with (by their number), or whose group it is. */
  customerId?: string;
  /** The job the chat is on (a job's «WhatsApp» tab): its documents first. */
  jobId?: string;
  /** A company's own group chat: what goes there has no prices — never an estimate or an invoice. */
  group?: boolean;
}

interface Act {
  key: string;
  label: string;
  icon: Icon;
  color: string;
  run: () => void;
}

const carOf = (b: OrderBundle) => [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ');

/**
 * A chat that is not a customer's (v0.80.3, the owner: «если это не клиент или босс — при нажатии отправлять по выбору
 * инвойс или смету по поиску»): photos and files, and any job found — by its number, a plate, a car, a name or a number;
 * nothing typed — the jobs on the board — its quote or its invoice as a PDF, into this chat at once. (To the customer
 * himself an estimate goes from his own chat, where it is frozen once sent; here it is only a document.)
 */
function AnyQuick({ chatId, opened, onClose, onFiles }: { chatId: string; opened: boolean; onClose: () => void; onFiles: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction({ exclusive: true });
  const [query, setQuery] = useState('');
  const [jobs, setJobs] = useState<OrderBundle[] | null>(null);
  useEffect(() => {
    if (opened) setQuery('');
  }, [opened]);
  useEffect(() => {
    if (!opened) return undefined;
    let alive = true;
    const timer = window.setTimeout(() => void findJobs(query).then((r) => alive && setJobs(r)), query ? 200 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [opened, query]);
  // v0.99 (audit W21): a job's quote or invoice from a chat that is not its customer's (a supplier, the work group) is seen
  // first in «Проверить и отправить» — its prices went to a supplier at one tap before. A group of the garage gets no prices
  // at all; a supplier gets «Заявка» — the parts' list without prices.
  const group = chatId.endsWith('@g.us');
  const sendDoc = (b: OrderBundle, kind: 'quote' | 'invoice') =>
    void run(async () => {
      const inv = activeInvoice(b.invoices);
      const file = kind === 'invoice' && inv ? await invoicePdf(inv.id) : await quotationPdf(b.order.id);
      const plate = b.vehicle.plate?.number ? formatPlate(b.vehicle.plate, lang) : '';
      const caption = [`№${b.order.number}`, carOf(b), plate].filter(Boolean).join(' · ');
      // Not the customer's chat (v1.18.7, stress audit Е5): the review says the paper has the customer's prices.
      askToSend([{ key: `doc:${chatId}:${b.order.id}:${kind}:${Date.now()}`, chat: chatId, title: `${caption} · ${t('wa.quick.withPrices')}`, parts: [{ data: await blobBase64(file.blob), name: file.filename, mime: 'application/pdf', caption, remake: kind === 'invoice' && inv ? { kind: 'invoice', id: inv.id } : { kind: 'quote', id: b.order.id } }] }]);
      haptic('light');
      onClose();
    });
  const sendList = (b: OrderBundle) =>
    void run(async () => {
      const parts = liveLines(b.items).filter((i) => i.kind === 'part');
      const text = partsRequestText(b.vehicle, parts.length ? parts : liveLines(b.items).filter((i) => i.kind !== 'discount'), { from: garageSigner(await getSettings()) });
      askToSend([{ key: `list:${chatId}:${b.order.id}:${Date.now()}`, chat: chatId, title: [`№${b.order.number}`, carOf(b)].filter(Boolean).join(' · '), parts: [{ text }] }]);
      haptic('light');
      onClose();
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('wa.quick.title')}>
      <Stack gap="sm" data-wa-quick-any>
        <button type="button" className="wa-quick-files" onClick={() => (onClose(), onFiles())} data-wa-quick-act="files">
          <IconPaperclip size={20} stroke={1.9} aria-hidden />
          {t('wa.quick.files')}
        </button>
        {waShotCan() && (
          <button type="button" className="wa-quick-files" onClick={() => (onClose(), askShot(chatId))} data-wa-quick-act="shot">
            <IconScreenshot size={20} stroke={1.9} aria-hidden />
            {t('wa.shot.title')}
          </button>
        )}
        <SearchField value={query} onChange={setQuery} placeholder={t('wa.quick.find')} />
        {jobs === null ? (
          <Group justify="center" py="md">
            <Loader size="sm" />
          </Group>
        ) : jobs.length === 0 ? (
          <Text c="dimmed" ta="center" py="sm">
            {t('wa.noFound')}
          </Text>
        ) : (
          <List>
            {jobs.map((b) => {
              const inv = activeInvoice(b.invoices);
              const lines = liveLines(b.items).some((i) => i.kind !== 'discount');
              const plate = b.vehicle.plate?.number ? formatPlate(b.vehicle.plate, lang) : '';
              return (
                <ListRow
                  key={b.order.id}
                  title={<span data-wa-quick-job={b.order.id}>{[`№${b.order.number}`, carOf(b)].filter(Boolean).join(' · ')}</span>}
                  subtitle={
                    <span className="wa-quick-sub">
                      <StatusTag status={statusOf(b)} />
                      {plate && <span className="tnum">{plate}</span>}
                      {b.customer.name && <span>{b.customer.name}</span>}
                    </span>
                  }
                  // Under the row, not beside it (v1.20.4, design audit 01/12, W1–W2): beside it they took the row's width — «№354» stood
                  // letter by letter, the title of the next rows was gone.
                  below={
                    <span className="wa-quick-docs">
                      {lines && (
                        <button type="button" className="chip" disabled={busy} onClick={() => sendList(b)} data-wa-quick-doc="list">
                          <IconFileText size={16} stroke={2} aria-hidden />
                          {t('wa.quick.list')}
                        </button>
                      )}
                      {lines && !group && (
                        <button type="button" className="chip" disabled={busy} onClick={() => sendDoc(b, 'quote')} data-wa-quick-doc="quote">
                          <IconFileDollar size={16} stroke={2} aria-hidden />
                          {t('wa.quick.estimate')} · {t('wa.quick.withPrices')}
                        </button>
                      )}
                      {inv && !group && (
                        <button type="button" className="chip" disabled={busy} onClick={() => sendDoc(b, 'invoice')} data-wa-quick-doc="invoice">
                          <IconFileInvoice size={16} stroke={2} aria-hidden />
                          {t('wa.quick.invoice')} · {t('wa.quick.withPrices')}
                        </button>
                      )}
                    </span>
                  }
                />
              );
            })}
          </List>
        )}
      </Stack>
    </Modal>
  );
}

/** The chat on the screen is asked for its screenshot. */
export const askShot = (chat: string) => window.dispatchEvent(new CustomEvent('mg-wa-shot', { detail: { chat } }));

export function ChatQuick(props: { chatId: string; quick: QuickFor; desk: boolean; at: { x: number; y: number } | null; opened: boolean; onClose: () => void; onFiles: () => void }) {
  // Not a customer's chat (nor a company's own group): any job's documents, found.
  if (!props.quick.customerId && !props.quick.jobId) return <AnyQuick chatId={props.chatId} opened={props.opened} onClose={props.onClose} onFiles={props.onFiles} />;
  return <CustomerQuick {...props} />;
}

function CustomerQuick({ chatId, quick, desk, at, opened, onClose, onFiles }: { chatId: string; quick: QuickFor; desk: boolean; at: { x: number; y: number } | null; opened: boolean; onClose: () => void; onFiles: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run, busy } = useAction();
  const [data, setData] = useState<ChatJobs | null>(null);
  const [jq, setJq] = useState('');
  const [send, setSend] = useState<{ req: SendRequest; orderId: string } | null>(null);
  const [qty, setQty] = useState<{ b: OrderBundle; go: () => void } | null>(null);
  const [statement, setStatement] = useState(false);
  // The lines of the job asked about, as they are now: a quantity put right shows at once.
  const qtyJob = qty?.b.order.id;
  const qtyItems = useScreenLiveQuery(() => (qtyJob ? db.items.where('orderId').equals(qtyJob).toArray() : []), [qtyJob]);

  // Read when «＋» is pressed (the jobs change between two presses).
  useEffect(() => {
    if (!opened) return undefined;
    let alive = true;
    const timer = window.setTimeout(() => void chatJobs(quick.customerId, quick.jobId, jq).then((d) => alive && setData(d)), jq ? 150 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [opened, quick.customerId, quick.jobId, jq]);

  const close = (then?: () => void) => () => {
    onClose();
    then?.();
  };
  const jobActs = (b: OrderBundle): Act[] => {
    const oid = b.order.id;
    if (quick.group) return [{ key: 'report', label: t('wa.quick.report'), icon: IconBuildingCommunity, color: 'teal', run: () => void run(() => sendClientReport(oid), 'wa.sentToGroup') }];
    const d = jobDocs(b);
    const acts: Act[] = [];
    const estimate = d.estimate;
    if (estimate) {
      // Into this chat (v1.18.7, Е3), not to the number on the customer's card.
      const go = () => void run(async () => setSend({ req: { ...(await estimate.make()), chat: chatId }, orderId: oid }));
      // The quote that goes again says which and of when (v1.18.7, stress audit Е13: a line without a price — the old one went as «Смета»).
      const label = estimate.again ? t('wa.quick.estimateAgain', { n: estimate.again.number, day: formatDate(estimate.again.at) }) : t('wa.quick.estimate');
      acts.push({ key: 'estimate', label, icon: IconFileDollar, color: 'violet', run: () => (d.qtyAsk ? setQty({ b, go }) : go()) });
    }
    const invoice = d.invoice;
    if (invoice) acts.push({ key: 'invoice', label: t('wa.quick.invoice'), icon: IconFileInvoice, color: 'green', run: () => setSend({ req: { ...invoice(), chat: chatId }, orderId: oid }) });
    return acts;
  };
  const customer = data?.customer;
  const jobs = data?.jobs ?? [];
  const tops: Act[] = [
    { key: 'files', label: t('wa.quick.files'), icon: IconPaperclip, color: 'blue', run: onFiles },
    // v1.131 (№153): the chat photographed — its sheet is the chat's (ChatThread.tsx)
    ...(waShotCan() ? [{ key: 'shot', label: t('wa.shot.title'), icon: IconScreenshot, color: 'teal', run: () => askShot(chatId) }] : []),
    ...(customer ? [{ key: 'newJob', label: t('wa.quick.newJob'), icon: IconPlus, color: 'cobalt', run: () => navigate(`/orders/new?customerId=${customer.id}`) }] : []),
    ...(customer ? [{ key: 'customer', label: t('wa.quick.customer'), icon: IconUser, color: 'indigo', run: () => navigate(`/customers/${customer.id}`) }] : []),
    // The statement with its invoices (v1.36): owed or not — once there is an invoice; never into a company's group (its prices).
    ...(customer && (data.owesFils > 0 || data.invoiced) && !quick.group ? [{ key: 'statement', label: t('wa.quick.statement'), icon: IconFileText, color: data.owesFils > 0 ? 'red' : 'grape', run: () => setStatement(true) }] : []),
  ];
  const plate = (b: OrderBundle) => (b.vehicle.plate?.number ? formatPlate(b.vehicle.plate, lang) : '');

  const sheets = (
    <>
      {customer && <SendDialog customer={customer} request={send?.req ?? null} onClose={() => setSend(null)} onSent={() => send && void syncStage(send.orderId)} />}
      {qty && (
        <QtyCheckSheet
          items={liveLines(qtyItems?.length ? qtyItems : qty.b.items)}
          lang={qty.b.order.docLanguage}
          opened={!!qty}
          onClose={() => setQty(null)}
          onGo={() => {
            const go = qty.go;
            setQty(null);
            go();
          }}
          goLabel={t('wa.quick.estimate')}
        />
      )}
      {/* The statement into this chat (v1.36): its sheet — the invoices picked, the charges, then «В чат» with the words. */}
      {customer && <LazySheet opened={statement}>{(o) => <StatementSheet customerId={customer.id} chat={chatId} orderId={quick.jobId} opened={o} onClose={() => setStatement(false)} />}</LazySheet>}
    </>
  );

  if (desk) {
    const items: DeskMenuItem[] = [
      ...tops.slice(0, 1).map((a) => ({ key: a.key, label: a.label, icon: a.icon, onClick: a.run })),
      ...jobs.flatMap((b) => {
        const name = [carOf(b), [b.vehicle.plate?.code, b.vehicle.plate?.number].filter(Boolean).join(' ')].filter(Boolean).join(' ');
        const acts = jobActs(b);
        return [
          ...acts.map((a, i) => ({ key: `${b.order.id}-${a.key}`, label: `${a.label} — ${name}`, icon: a.icon, onClick: a.run, divided: i === 0 })),
          { key: `${b.order.id}-open`, label: `${t('wa.quick.job')} — ${name}`, icon: IconCar, onClick: () => navigate(`/orders/${b.order.id}`), divided: !acts.length },
        ];
      }),
      ...tops.slice(1).map((a, i) => ({ key: a.key, label: a.label, icon: a.icon, onClick: a.run, divided: i === 0 })),
    ];
    return (
      <>
        <DeskMenu at={opened ? at : null} items={items} onClose={onClose} label={t('wa.quick.title')} width={320} />
        {sheets}
      </>
    );
  }

  return (
    <>
      <Modal opened={opened} onClose={onClose} title={customer ? customer.name || t('wa.quick.title') : t('wa.quick.title')}>
        {/* v1.54 (С6): the customer's line — what they owe, their cars here and what we wait for. */}
        {customer && <CustomerLineOf customerId={customer.id} />}
        {/* (four in a row, small — as «…» of a job, v1.108) */}
        <div className="job-acts-card wa-card-acts" data-wa-quick>
          {tops.map((a) => (
            <button key={a.key} type="button" className="action-tile job-act" onClick={close(a.run)} data-wa-quick-act={a.key}>
              <span className="tile-icon" style={{ '--c': `var(--mantine-color-${a.color}-6)` } as React.CSSProperties}>
                <a.icon size={22} stroke={1.8} aria-hidden />
              </span>
              <span>{a.label}</span>
            </button>
          ))}
        </div>
        {!data && (quick.customerId || quick.jobId) ? (
          <Group justify="center" py="md">
            <Loader size="sm" />
          </Group>
        ) : jobs.length > 0 || jq ? (
          <>
            <div className="group-title wa-quick-title">{t('wa.quick.jobs')}</div>
            {(data?.more || jq) && <SearchField value={jq} onChange={setJq} placeholder={t('wa.quick.find')} />}
            <List>
              {jobs.map((b) => (
                <ListRow
                  key={b.order.id}
                  onClick={close(() => navigate(`/orders/${b.order.id}`))}
                  // Its number and plate first (Е8: a company's cars are alike), the car under them.
                  title={<span data-wa-quick-job={b.order.id}>{[`№${b.order.number}`, plate(b)].filter(Boolean).join(' · ')}</span>}
                  subtitle={
                    <span className="wa-quick-sub">
                      <StatusTag status={statusOf(b)} />
                      {carOf(b) && <span>{carOf(b)}</span>}
                    </span>
                  }
                  // Under the row, not beside it (v1.20.4, design audit 01/12, W1–W2): beside it they took the row's width — «№354» stood
                  // letter by letter, the title of the next rows was gone.
                  below={
                    <span className="wa-quick-docs">
                      {jobActs(b).map((a) => (
                        <button
                          key={a.key}
                          type="button"
                          className="chip"
                          disabled={busy}
                          data-wa-quick-doc={a.key}
                          onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                            a.run();
                          }}
                        >
                          <a.icon size={16} stroke={2} aria-hidden />
                          {a.label}
                        </button>
                      ))}
                    </span>
                  }
                />
              ))}
            </List>
          </>
        ) : null}
      </Modal>
      {sheets}
    </>
  );
}

