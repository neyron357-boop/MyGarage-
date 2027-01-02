import i18n from '../i18n';
import { customerAccount, statementChoice } from './account';
import { statementPdf } from './debtDocs';
import { expenseFilePdf, invoicePdf, quotationPdf, versionPdf } from './documents';
import { blobBase64, type OutPart } from './waOutbox';

/*
 * A file of a message waiting to go, made again (v1.18.7, stress audit 30/11, Е14): the files of «Ждут отправки» and of the
 * device's own queue were kept only while the app was open — a restart, or a device short of room, sent the words «во
 * вложении» without the file, or lost the message. A PDF the app makes says how to make it (`OutPart.remake`); kept without
 * its bytes when room is short, it is made again when it goes. One that cannot be (a photo picked by hand) — `lost`, said on
 * its card.
 */

/** v1.170 (note №17): a file made ahead, off the page, while its card is read — by the part's own recipe; gone with the message. */
const ahead = new WeakMap<object, Promise<{ data: string; name: string }>>();

/** The file of a part, made ahead or now (the same one both ways); made in vain — made again when asked. */
export function makeAhead(p: OutPart): Promise<{ data: string; name: string }> {
  const r = p.remake!;
  const had = ahead.get(r);
  if (had) return had;
  const made = makeFile(r);
  ahead.set(r, made);
  made.catch(() => ahead.delete(r));
  return made;
}

/**
 * v1.170: the statement with a reminder comes to the sum of its words, to the fils — without the invoice of a car still here (`issued`, v1.36)
 * and without one paid over (the words do not take it off).
 */
export async function owedKeys(customerId: string): Promise<string[] | undefined> {
  const [account, choice] = await Promise.all([customerAccount(customerId), statementChoice(customerId)]);
  if (!account || !choice) return undefined;
  const over = new Set(choice.lines.filter((l) => l.balanceFils < 0).map((l) => l.key));
  return account.lines.map((l) => l.key).filter((k) => !over.has(k));
}

async function fileOf(r: NonNullable<OutPart['remake']>): Promise<{ blob: Blob; filename: string } | undefined> {
  return (
    r.kind === 'invoice'
      ? await invoicePdf(r.id)
      : r.kind === 'version'
        ? await versionPdf(r.id)
        : r.kind === 'quote'
          ? await quotationPdf(r.id)
          : r.kind === 'expense'
            ? await expenseFilePdf(r.id)
            : r.kind === 'day'
              ? // v1.90: the day report — made when it goes, with the books as they are then (a close after it was queued too).
                (await (await import('./dayReport')).dayReportFile(r.id)).pdf
              : r.kind === 'book'
                ? // v1.97: the money book in Excel up to the day — with the day report (the manager's note #82).
                  await (await import('./moneySheet')).exportMoneySheet(r.id).then((file) => ({ blob: file as Blob, filename: file.name }))
                : r.kind === 'owner'
                  ? // v1.153: the job for the owner to check — as the job is when it goes
                    (await (await import('./ownerCheck')).ownerCheckFile(r.id, i18n.language === 'en' ? 'en' : 'ru')).pdf
                  : await statementPdf(r.id, undefined, { keys: await owedKeys(r.id) })
  );
}

async function makeFile(r: NonNullable<OutPart['remake']>): Promise<{ data: string; name: string }> {
  const f = await fileOf(r);
  if (!f) throw new Error('no file');
  return { data: await blobBase64(f.blob), name: f.filename };
}

export async function remakeParts(parts: OutPart[]): Promise<OutPart[]> {
  return Promise.all(
    parts.map(async (p) => {
      if (p.data || !p.remake) return p;
      try {
        const f = await (ahead.get(p.remake) ?? makeFile(p.remake));
        return { ...p, data: f.data, name: p.name ?? f.name };
      } catch {
        return { ...p, lost: true };
      }
    }),
  );
}

