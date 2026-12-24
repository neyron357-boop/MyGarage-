import { Modal, Text } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../../db/db';
import { formatDate } from '../../../domain/dates';
import { expenseEntry } from '../../../domain/ledger';
import { expenseNoteLine } from '../../../domain/paperLines';
import type { Expense, ExpenseCategory } from '../../../domain/types';
import { likelyJobsFor, type JobOption } from '../../../services/receipts';
import { List, ListRow, Money } from '../../../ui/components';
import { useAction, usePhone, useScreenLiveQuery } from '../../../ui/hooks';
import { SheetFor } from '../../../ui/lazy';
import { EntryDetails } from '../LedgerTab';

/*
 * «Чеки без заказа» (v0.99, audit Ф26; v1.118 — on the Money Tracker, opened by the net profit's own warning): parts and contractors put on
 * no job, then one of them with its likely jobs.
 */

/** One of them: its sheet (the job one tap among its likely ones), read live. */
function LooseExpense({ id, suggest, cats, label, opened, onClose, onReport }: { id: string; suggest: JobOption[]; cats: ExpenseCategory[]; label: string; opened: boolean; onClose: () => void; onReport: () => void }) {
  const e = useScreenLiveQuery(() => db.expenses.get(id), [id]);
  if (!e) return null;
  return <EntryDetails entry={{ ...expenseEntry(e), cashAfter: 0, cardAfter: 0 }} label={label} cats={cats} opened={opened} onClose={onClose} onReport={onReport} suggest={e.orderId ? [] : suggest} />;
}

export function LooseSheet({ opened, onClose, expenses, cats, catName }: { opened: boolean; onClose: () => void; expenses: Expense[]; cats: ExpenseCategory[]; catName: (id: string) => string }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const { run } = useAction();
  const [loose, setLoose] = useState<{ e: Expense; suggest: JobOption[] } | null>(null);
  return (
    <>
      <Modal opened={opened} onClose={onClose} title={t('report.looseTitle')}>
        <Text size="sm" c="dimmed" mb="sm">
          {t(phone ? 'report.looseHint' : 'report.looseHintDesk')}
        </Text>
        <List>
          {expenses.map((e) => (
            <ListRow
              key={e.id}
              chevron
              onClick={() => void run(async () => setLoose({ e, suggest: await likelyJobsFor(e) }))}
              title={e.vendor || catName(e.categoryId)}
              subtitle={[formatDate(e.date), expenseNoteLine(e)].filter(Boolean).join(' · ')}
              right={<Money fils={e.amountFils} size="sm" />}
            />
          ))}
        </List>
      </Modal>
      <SheetFor value={loose}>{(l, o) => <LooseExpense id={l.e.id} suggest={l.suggest} cats={cats} label={catName(l.e.categoryId)} opened={o} onClose={() => setLoose(null)} onReport={() => (setLoose(null), onClose())} />}</SheetFor>
    </>
  );
}
