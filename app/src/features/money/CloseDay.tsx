import { Alert, Box, Button, Modal, Stack, Text, TextInput } from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatAed } from '../../domain/money';
import { removeEntry } from '../../services/entries';
import { cashState, closeCashDay, setClosingReason } from '../../services/money';
import { Money, MoneyInput, undoToast } from '../../ui/components';
import { useAction } from '../../ui/hooks';
import { useKeepTyped } from '../../ui/keepTyped';

/*
 * The count and its reason as sheets of their own (v1.146): a remark of «Отчёт дня» — «Касса — ещё не пересчитана», «Недостача —
 * причина не указана» — is put right right there, over the report, which reads the day again after. The count is the one of «Касса»
 * (`closeCashDay`): all the money not counted yet, today.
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
  const { run, busy } = useAction({ exclusive: true });
  const st = useLiveQuery(cashState, []);
  const [actual, setActual] = useState<number>();
  const [comment, setComment] = useState('');
  const keep = useKeepTyped(opened && actual !== undefined, onClose);
  const diff = st && actual !== undefined ? actual - st.expected : 0;
  const save = () =>
    run(async () => {
      const c = await closeCashDay(actual ?? 0, comment);
      onClose();
      onChanged();
      undoToast(t('cash.closed'), t('common.undo'), () => void removeEntry({ source: 'closing', id: c.id }).then(onChanged));
    });
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={t('cash.closeDay')}>
      {keep.ask}
      <Stack data-close-day>
        <Box className="surface-soft" p="md">
          <div className="eyebrow">{t('cash.shouldBe')}</div>
          <Text fz={28} component="div" mih={36}>
            {st && <Money fils={st.expected} display />}
          </Text>
        </Box>
        <MoneyInput label={t('cash.counted')} value={actual} onChange={setActual} autoFocus />
        {st && actual !== undefined && diff === 0 && <Alert color="green">{t('cash.match')}</Alert>}
        {diff !== 0 && (
          <>
            <Alert color={diff < 0 ? 'red' : 'orange'} title={t(diff < 0 ? 'cash.short' : 'cash.over', { sum: formatAed(Math.abs(diff)) })} data-cash-diff={diff < 0 ? 'short' : 'over'} />
            <Why value={comment} onChange={setComment} />
          </>
        )}
        <Button loading={busy} disabled={!st || actual === undefined || (diff !== 0 && !comment.trim())} leftSection={<IconLock size={18} />} onClick={save} data-cash-close>
          {actual === undefined ? t('cash.close') : `${t('cash.close')} · ${formatAed(actual)}`}
        </Button>
      </Stack>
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
