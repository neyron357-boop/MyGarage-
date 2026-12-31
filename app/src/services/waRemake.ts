import i18n from '../i18n';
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

export async function remakeParts(parts: OutPart[]): Promise<OutPart[]> {
  return Promise.all(
    parts.map(async (p) => {
      if (p.data || !p.remake) return p;
      try {
        const r = p.remake;
        const f =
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
                        : await statementPdf(r.id);
        if (!f) throw new Error('no file');
        return { ...p, data: await blobBase64(f.blob), name: p.name ?? f.filename };
      } catch {
        return { ...p, lost: true };
      }
    }),
  );
}

