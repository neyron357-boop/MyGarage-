import { Box, Button, Text } from '@mantine/core';
import { IconExternalLink } from '@tabler/icons-react';
import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { db } from '../../db/db';
import { formatDate } from '../../domain/dates';
import { matchInvoices, type InvoiceDoc, type InvoiceMatch } from '../../domain/invoiceSearch';
import { expenseEntry } from '../../domain/ledger';
import { viewPdf } from '../../services/documents';
import { INVOICE_TABLES, loadInvoiceIndex } from '../../services/invoiceSearch';
import { mediaBlob } from '../../services/media';
import { useCalmQuery } from '../../ui/calmQuery';
import { List, ListRow, MediaImage, Money } from '../../ui/components';
import { useScreenLiveQuery } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { PaperViewer } from '../../ui/PaperImage';
import { Marked } from '../search/Marked';
import { EntryDetails, useCategoryLabel } from './LedgerTab';

/*
 * The invoice a part was bought on, found by its line (v1.77, the owner: «по позициям я нашел этот инвойс, сразу открыл
 * фотографию этого инвойса с ценами… проверил, посмотрел фотографию»): the lines found (domain/invoiceSearch.ts) — the photo of
 * the paper as a small square, the line as printed with the words found marked, the seller, the day, the paper's number, the
 * price per piece when the paper gave one; a tap — the photo itself on the whole screen (a PDF — in the app's PDF view), and
 * from there «Инвойс» (the multi-scanner's paper: its lines and prices) or «Расход» (the expense the receipt is).
 */

/** What is read for the search: nothing until a word is typed, then kept while the screen lives (read again on a change). */
export function useInvoiceSearch(q: string, only?: InvoiceDoc['source']): { matches: InvoiceMatch[]; total: number } | undefined {
  const typed = q.trim().length >= 2;
  const [want, setWant] = useState(typed);
  useEffect(() => {
    if (typed) setWant(true);
  }, [typed]);
  const index = useCalmQuery(INVOICE_TABLES, () => (want ? loadInvoiceIndex() : Promise.resolve(undefined)), [want]);
  return useMemo(() => {
    if (!index || !typed) return undefined;
    return matchInvoices(only ? index.filter((d) => d.source === only) : index, q, 60);
  }, [index, q, typed, only]);
}

/** An invoice to show: its photo, whose it is. */
export interface InvoiceShown {
  source: InvoiceDoc['source'];
  id: string;
  mediaId: string;
  seller?: string;
  date?: string;
}

/** Once the photo's view has taken its step of the history away (it does so a moment after it closes), then `fn`. */
export function afterViewer(fn: () => void) {
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    window.removeEventListener('popstate', go);
    window.setTimeout(fn, 0);
  };
  window.addEventListener('popstate', go);
  window.setTimeout(go, 500);
}

/**
 * An invoice's photo opened by a tap: a photo — on the whole screen, as a paper (its scan, «Фото · Скан», «Печать»), with
 * «Инвойс» (its sheet among the supplier papers) or «Расход» (its sheet); a PDF — the app's PDF view. `node` — put it in the screen.
 */
export function useInvoicePhoto({ record = true }: { /** v1.98: «Инвойс» / «Расход» under the photo (leaving the screen for the record) — not from a sheet. */ record?: boolean } = {}): { open: (s: InvoiceShown) => Promise<void>; node: ReactNode } {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [shown, setShown] = useState<InvoiceShown | null>(null);
  const [entry, setEntry] = useState<string | null>(null);
  const open = useCallback(async (s: InvoiceShown) => {
    const m = await db.media.get(s.mediaId);
    if (m?.kind === 'pdf') {
      const blob = await mediaBlob(s.mediaId);
      if (blob) viewPdf({ blob, filename: `${s.seller ?? 'invoice'}.pdf` });
      return;
    }
    setShown(s);
  }, []);
  const node = (
    <>
      {shown && (
        <PaperViewer
          photos={[{ id: shown.mediaId, kind: 'sure', title: [shown.seller, shown.date ? formatDate(shown.date) : ''].filter(Boolean).join(' · ') }]}
          index={0}
          onIndex={() => undefined}
          onClose={() => setShown(null)}
          title={['Scan', shown.seller, shown.date].filter(Boolean).join(' - ')}
          actions={record ? () => (
            <Button
              radius="xl"
              size="md"
              variant="default"
              className="viewer-pill"
              leftSection={<IconExternalLink size={18} />}
              data-invoice-record={shown.source}
              onClick={() => {
                const s = shown;
                setShown(null);
                afterViewer(() => (s.source === 'paper' ? navigate(`/money/papers?open=${encodeURIComponent(s.id)}`) : setEntry(s.id)));
              }}
            >
              {t(shown.source === 'paper' ? 'invoiceFind.paper' : 'invoiceFind.expense')}
            </Button>
          ) : undefined}
        />
      )}
      <SheetFor value={entry}>{(id, o) => <ExpenseById id={id} opened={o} onClose={() => setEntry(null)} />}</SheetFor>
    </>
  );
  return { open, node };
}

/** An expense's own sheet (the receipt's photo, its positions, what can be changed), read live. */
function ExpenseById({ id, opened, onClose }: { id: string; opened: boolean; onClose: () => void }) {
  const data = useScreenLiveQuery(async () => {
    const [e, cats] = await Promise.all([db.expenses.get(id), db.expenseCategories.toArray()]);
    return { e, cats };
  }, [id]);
  const label = useCategoryLabel(data?.cats);
  if (!data?.e) return null;
  const entry = { ...expenseEntry(data.e), cashAfter: 0, cardAfter: 0 };
  return <EntryDetails entry={entry} label={label(entry)} cats={data.cats} opened={opened} onClose={onClose} />;
}

/** The invoice's square (its photo; a PDF's — its first page as kept). */
const Thumb = ({ id }: { id: string }) => (
  <span className="invoice-hit-thumb">
    <MediaImage id={id} h="100%" w="100%" radius="sm" />
  </span>
);

const InvoiceHitRow = memo(function InvoiceHitRow({ m, onOpen }: { m: InvoiceMatch; onOpen: (doc: InvoiceDoc) => void }) {
  const { t } = useTranslation();
  const { doc } = m;
  const line = doc.lines[m.lines[0] ?? 0];
  const more = (m.lines.length || doc.lines.length) - 1;
  return (
    <ListRow
      onClick={() => onOpen(doc)}
      left={<Thumb id={doc.mediaId} />}
      title={
        <span className="invoice-hit-name" data-invoice-hit={doc.key}>
          {line ? <Marked text={line.name} terms={m.highlight} /> : (doc.seller ?? '')}
          {line && line.qty !== 1 && (
            <Text span inherit c="dimmed" className="tnum">
              {` ×${line.qty}`}
            </Text>
          )}
          {more > 0 && (
            <Text span inherit c="dimmed" className="tnum">
              {` +${more}`}
            </Text>
          )}
        </span>
      }
      subtitle={[doc.seller ?? t('papers.noSeller'), formatDate(doc.date), doc.invoiceNo ? `№ ${doc.invoiceNo}` : '', doc.source === 'expense' ? t('invoiceFind.receipt') : ''].filter(Boolean).join(' · ')}
      right={line?.unitFils !== undefined ? <Money fils={line.unitFils} bare /> : undefined}
    />
  );
});

/**
 * The invoices found (`useInvoiceSearch`): the first `max` (the newest), «Все N» shows the rest; a tap — the invoice's photo.
 * Nothing found — nothing.
 */
export function InvoiceHits({ found, q, max = 5, mt, title }: { found?: { matches: InvoiceMatch[]; total: number }; q: string; max?: number; mt?: string | number; title?: string }) {
  const { t } = useTranslation();
  const photo = useInvoicePhoto();
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [q]);
  const onOpen = useCallback((d: InvoiceDoc) => void photo.open({ source: d.source, id: d.id, mediaId: d.mediaId, seller: d.seller, date: d.date }), [photo.open]);
  const list = found?.matches ?? [];
  const shown = all ? list : list.slice(0, max);
  return (
    <>
      {!!list.length && (
        // As «Брали по инвойсам» and «По номеру детали» beside it: the title with its count, the rows.
        <Box mt={mt ?? 'xl'} data-invoice-hits={found!.total}>
          <div className="group-title">
            {title ?? t('invoiceFind.title')} <span className="count">{found!.total}</span>
          </div>
          <div>
            <List>
              {shown.map((m) => (
                <InvoiceHitRow key={m.doc.key} m={m} onOpen={onOpen} />
              ))}
              {shown.length < list.length && (
                <ListRow
                  onClick={() => setAll(true)}
                  title={
                    <Text span inherit c="cobalt.6" fw={500} data-invoice-all>
                      {t('invoiceFind.all', { n: list.length })}
                    </Text>
                  }
                />
              )}
            </List>
          </div>
        </Box>
      )}
      {photo.node}
    </>
  );
}
