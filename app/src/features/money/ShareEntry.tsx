import { Button } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconShare2 } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { formatDate } from '../../domain/dates';
import { activeInvoice } from '../../domain/invoice';
import type { LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { paperListText } from '../../domain/paperLines';
import { formatPlate } from '../../domain/plates';
import { papersWithInvoicePdf } from '../../services/documents';
import { cardBlob, mediaBlob } from '../../services/media';
import { paidSignatureOf } from '../../services/paidSign';
import { onScanChoice, paperKindOf, scanChoice, type PaperKind } from '../../services/paperScan';
import { entryProofs } from '../../services/proofs';
import { copyText } from '../../ui/clipboard';
import { haptic } from '../../ui/haptics';
import { useLang, useScreenLiveQuery } from '../../ui/hooks';
import { downloadFile } from '../../ui/share';
import { wayLabel } from './MoneyEntry';

/**
 * A money operation to the owner in one tap (v0.68, the user: «кнопку поделиться, которая отправляет владельцу что
 * было — сразу инвойс работы и фотографию, которую загрузил в эту операцию, например чек; так же и в расходах»): the
 * share sheet with what it was (the sum, how, the day, the job and its car, whom it is owed, the note), its photos (the
 * receipt, the proofs — at the card's size) and, money in for a job, the job's invoice. An iPhone shares only right in
 * the tap: the files are made beforehand, a moment after the sheet opens. Where nothing can be shared (a PC browser
 * without it), the text is copied and the files are saved.
 */
export function ShareEntryButton({ entry, label }: { entry: LedgerEntry; label: string }) {
  const { t } = useTranslation();
  const lang = useLang();
  const about = useScreenLiveQuery(async () => {
    const order = entry.orderId ? await db.orders.get(entry.orderId) : undefined;
    const vehicleId = order?.vehicleId ?? entry.vehicleId;
    const customerId = order?.customerId ?? entry.customerId;
    const [proofs, vehicle, customer, invoices, sig] = await Promise.all([
      entryProofs(entry),
      vehicleId ? db.vehicles.get(vehicleId) : undefined,
      customerId ? db.customers.get(customerId) : undefined,
      // v1.68: an expense on a job too — its papers and the job's invoice go as one file.
      order ? db.invoices.where('orderId').equals(order.id).toArray() : [],
      // The receiver's signature under a debt given back (v1.61): with the photos.
      entry.kind === 'out' ? paidSignatureOf(entry.id) : undefined,
    ]);
    return { proofIds: proofs.map((m) => m.id), proofKinds: proofs.map((m) => paperKindOf(m)) as (PaperKind | undefined)[], order, vehicle, customer, invoiceId: activeInvoice(invoices)?.id, signatureId: sig?.id };
  }, [entry.id, entry.orderId, entry.vehicleId, entry.customerId, entry.kind, entry.credit?.expenseId]);
  const [files, setFiles] = useState<File[]>();
  // «Скан» / «Фото» picked for a photo (v1.67) — its file follows.
  const [picked, setPicked] = useState(0);
  useEffect(() => onScanChoice(() => setPicked((n) => n + 1)), []);
  const want = about ? [about.invoiceId ?? '', about.signatureId ?? '', ...about.proofIds.map((id) => `${id}:${scanChoice(id) ?? ''}`), picked].join('|') : undefined;
  useEffect(() => {
    if (!about) return;
    let alive = true;
    setFiles(undefined);
    const timer = window.setTimeout(async () => {
      const out: File[] = [];
      // The papers as scans and the job's invoice — one PDF, the invoice its last page (v1.68, the owner: «скан и инвойс работы были
      // в одном файле, но инвойс работы на последней странице»); a photo that is no paper — the photo at a card's size.
      const papers = about.proofIds.map((id, n) => ({ id, kind: about.proofKinds[n] })).filter((x) => x.kind || scanChoice(x.id) === 'scan');
      const what = [entry.kind === 'in' ? 'Payment' : 'Expense', entry.date, entry.vendor?.trim()].filter(Boolean).join(' ');
      const file = await papersWithInvoicePdf(papers, about.invoiceId, what, about.vehicle).catch(() => undefined);
      if (file) out.push(new File([file.blob], file.filename, { type: 'application/pdf' }));
      for (const [n, id] of about.proofIds.entries()) {
        if (file?.scans.includes(id)) continue;
        const blob = await cardBlob(id).catch(() => undefined);
        if (blob) out.push(new File([blob], `${entry.date}-${n + 1}.jpg`, { type: blob.type || 'image/jpeg' }));
      }
      if (about.signatureId) {
        const blob = await mediaBlob(about.signatureId).catch(() => undefined);
        if (blob) out.push(new File([blob], `${entry.date}-signature.png`, { type: blob.type || 'image/png' }));
      }
      if (alive) setFiles(out);
    }, 500);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // The files follow what is attached (a proof added, the invoice redone), not every read of the sheet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want, entry.date]);

  const text = () => {
    const v = about?.vehicle;
    const c = about?.customer;
    const car = v ? [v.make, v.model, formatPlate(v.plate)].filter(Boolean).join(' ') : '';
    const who = c ? (c.type === 'company' && c.companyName ? c.companyName : c.name) : '';
    const sign = entry.kind === 'in' ? '+' : '−';
    const head = [
      [label, entry.vendor].filter(Boolean).join(' · '),
      `${sign}${formatAed(entry.amountFils, lang)}`,
      [wayLabel(t, entry.method ?? (entry.purse === 'credit' ? 'credit' : 'cash'), entry.source === 'payment' ? 'in' : entry.kind), formatDate(entry.date)].join(' · '),
      [about?.order ? `№${about.order.number}` : '', car, who].filter(Boolean).join(' · '),
      // Owed to him (on credit), or paid to him (a debt given back — v1.61, a payment of a credit too).
      entry.owedTo ? t(entry.purse === 'credit' ? 'ledger.shareOwed' : 'ledger.sharePaidTo', { name: entry.owedTo }) : '',
      (entry.source === 'expense' ? entry.expenseNote : entry.note) ?? '',
    ].filter(Boolean);
    // The receipt's positions (v0.77, the owner: «в WhatsApp — по списку, в правильном формате»): after a blank line, a
    // numbered line each — WhatsApp shows them as a list.
    const list = entry.lines?.length ? ['', ...paperListText(entry.lines)] : [];
    return [...head, ...list].join('\n');
  };
  const share = () => {
    haptic('light');
    const list = files ?? [];
    const body = text();
    if (typeof navigator.share === 'function') {
      const data: ShareData = list.length && navigator.canShare?.({ files: list }) ? { files: list, text: body } : { text: body };
      navigator.share(data).catch(() => undefined);
      return;
    }
    void copyText(body).then((ok) => ok && notifications.show({ color: 'green', message: t('common.copied') }));
    list.forEach(downloadFile);
  };
  return (
    <Button variant="light" fullWidth leftSection={<IconShare2 size={18} />} loading={!files} onClick={share} data-share-entry>
      {t('common.share')}
    </Button>
  );
}
