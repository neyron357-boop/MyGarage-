import { Button, Modal, Stack, TextInput } from '@mantine/core';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cashState, setClosingReason } from '../../services/money';
import { undoToast } from '../../ui/components';
import { useAction } from '../../ui/hooks';
import { useKeepTyped } from '../../ui/keepTyped';
import { CashCount } from './CashCount';

/*
 * The count and its reason as sheets of their own (v1.146): a remark of «Отчёт дня» — «Касса — ещё не пересчитана», «Недостача —
 * причина не указана» — is put right right there, over the report, which reads the day again after. The count is the card of «Касса»
 * itself (`CashCount`, v1.153): one way of counting, and the day it closes is the card's.
 */

/** Why it differs: a chip or a word. */
function Why({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="chip-row wrap" data-diff-reasons>
        {(['change', 'unwritten', 'owner'] as const).map((r) => (
          <button key={r} type="button" className="chip" data-active={value === t(`cash.why.${r}`)} onClick={() => onChange(t(`cash.why.${r}`))}>
            {t(`cash.why.${r}`)}
          </button>
        ))}
      </div>
      <TextInput label={t('common.comment')} required value={value} onChange={(e) => onChange(e.currentTarget.value)} data-diff-why />
    </>
  );
}

export function CloseDaySheet({ opened, onClose, onChanged }: { opened: boolean; onClose: () => void; /** Counted — or taken back by «Отменить». */ onChanged: () => void }) {
  const { t } = useTranslation();
  const st = useLiveQuery(cashState, []);
  const [typed, setTyped] = useState(false);
  const keep = useKeepTyped(opened && typed, onClose);
  const over = { onClosed: () => (onClose(), onChanged()), onChanged, onTyped: setTyped };
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={t('cash.close')}>
      {keep.ask}
      <div className="cash-over" data-close-day>
        {st && <CashCount st={st} over={over} />}
      </div>
    </Modal>
  );
}

/** A count that differs with no reason written: the reason, nothing else — the figures are the count's. */
export function ClosingReasonSheet({ opened, id, title, onClose, onChanged }: { opened: boolean; id: string; title: string; onClose: () => void; onChanged: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const [why, setWhy] = useState('');
  const keep = useKeepTyped(opened && !!why.trim(), onClose);
  const save = () =>
    run(async () => {
      const before = await setClosingReason(id, why);
      onClose();
      onChanged();
      undoToast(why.trim(), t('common.undo'), () => void setClosingReason(id, before).then(onChanged));
    });
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={title}>
      {keep.ask}
      <Stack data-closing-reason>
        <Why value={why} onChange={setWhy} />
        <Button loading={busy} disabled={!why.trim()} onClick={save} data-closing-reason-save>
          {t('common.save')}
        </Button>
      </Stack>
    </Modal>
  );
}
