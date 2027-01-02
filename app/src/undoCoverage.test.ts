import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * v1.18.9 — the stress audit of 30/11, И2: «всё, что пишет деньги или решение клиента, — с «Отменить»» was broken in a dozen
 * places (Г1, Г5, Д4, Д9, Д10, Д12, Д15, Б4, Б8, В3, В5). This guard reads the screens: every call of a service that writes money
 * or the customer's answer has «Отменить» (`undoToast`, or the sheet's own undo) next to it, or is behind a question
 * (`ConfirmModal` / `onConfirm`). A new place without either fails here; a place that rightly has neither is listed below with why.
 */

const WRITES = ['cancelInvoiceAndArchive', 'takeReadyPrice', 'handOver', 'doneTodos', 'takeOwnStock', 'dropOwnStock', 'addPayment', 'closeUnpaid', 'leaveOnDebt', 'addExpense', 'addIncome', 'payCredit', 'paySupplier', 'addCashMovement', 'closeCashDay', 'answerLines', 'acceptCustomerAnswer', 'approveAll', 'refuseAll', 'repriceLine', 'updateEntry', 'markArrived', 'setDiscount', 'amendInvoice', 'editInvoice', 'discountInInvoice', 'quickInvoice', 'duplicateJob', 'takeFromStock', 'returnToStock', 'paySalary', 'addDeduction', 'chooseLineGroup', 'moveToGroup', 'copyToGroup', 'removeLineGroup', 'payDebtTo', 'payOver', 'addVoucher', 'takeFromVoucher', 'payFromVoucher', 'buyFromVoucher', 'agreeLines', 'agreeByClient', 'confirmByOwner', 'takeBackOk', 'takeBackClient', 'orderedByHand', 'draftToJob', 'takeOutOfDraft', 'takeBack', 'reviseLine', 'saveLine'];
const SAFE = /undoToast|undoGone|undoCredit|undoable|ConfirmModal|onConfirm|setConfirm|setFinish|setAmend|setRefuse/;
/** Places with neither, and why. */
const ALLOWED: Record<string, string> = {
  // the line's sheet: the new price is asked first (В3), then «Отменить» in PriceField itself
  'features/job/JobPage.tsx:repriceLine': 'asks «Клиент согласен лично / Отправить клиенту», then undo',
  // the discount sheet: a draft-time change, shown at once on the job and changed back in the same sheet
  'features/money/DiscountSheet.tsx:setDiscount': 'the same sheet takes it off; a quote waiting for the answer — said on the sheet first (v1.151)',
  // v1.107: the discount written into the issued invoice — behind the sheet's question (its ConfirmModal, «было → станет»)
  'features/money/DiscountSheet.tsx:discountInInvoice': 'asked first: was → will be',
  // «Заказать»: the row's × — behind the sheet's own question (its ConfirmModal, «Снять?»), whose yes calls `takeOff`
  'features/job/BuySheet.tsx:takeBackClient': 'asked first by the row’s ×',
  'features/job/BuySheet.tsx:takeBackOk': 'asked first by the row’s ×',
  // an operation's note, saved on leaving the field — words, not money; typed again in the same field
  'features/money/EntryDetails.tsx:updateEntry': 'the note on blur; the sum, the day and the way — with «Отменить» (Д9)',
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(f) && !/\.test\./.test(f) ? [p] : [];
  });
}

describe('И2: a write of money or of the customer’s answer has «Отменить» or a question', () => {
  const root = join(__dirname);
  const missing: string[] = [];
  for (const file of [...files(join(root, 'features')), ...files(join(root, 'ui'))]) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    const rel = file.slice(root.length + 1).replace(/\\/g, '/');
    lines.forEach((l, n) => {
      for (const w of WRITES) {
        if (!new RegExp(`\\b${w}\\(`).test(l) || /^\s*(\/\/|\*|import)/.test(l)) continue;
        const near = lines.slice(Math.max(0, n - 12), n + 12).join('\n');
        if (!SAFE.test(near) && !ALLOWED[`${rel}:${w}`]) missing.push(`${rel}:${n + 1} ${w}`);
      }
    });
  }
  it('every place says it can be taken back', () => expect(missing).toEqual([]));
});
