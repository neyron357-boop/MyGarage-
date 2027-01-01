import { Button, Modal, Stack, Text } from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatAed } from '../../domain/money';
import { setOpeningBalances } from '../../services/ledger';
import { List, ListRow, Money, MoneyInput, undoToast } from '../../ui/components';
import { useAction } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';

/**
 * «Начало учёта» (v1.164: it was the pencil on the black card of «Учёт», at a month's start — another figure): what the cash box had when the
 * book began, the last line of «Касса» under the days closed since. Until the first count it is put right here; after it the cash is counted
 * from the count — the sheet says so and has nothing to save (it offered «Сохранить», changed nothing and said «Сохранено»).
 */
export function OpeningRow({ cash, card, locked }: { cash: number; card: number; locked: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <List>
        <ListRow
          onClick={() => setOpen(true)}
          chevron={!locked}
          title={<span data-cash-start={locked ? 'locked' : 'open'}>{t('ledger.opening')}</span>}
          right={
            <span className="cash-start">
              <Money fils={cash} size="sm" fw={500} />
              {locked && <IconLock size={16} stroke={2} aria-hidden />}
            </span>
          }
        />
      </List>
      <SheetFor value={open}>{(_, o) => <OpeningSheet opened={o} onClose={() => setOpen(false)} cash={cash} card={card} locked={locked} />}</SheetFor>
    </>
  );
}

function OpeningSheet({ opened, onClose, cash, card, locked }: { opened: boolean; onClose: () => void; cash: number; card: number; locked: boolean }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [c, setC] = useState<number | undefined>(cash);
  const save = () =>
    run(async () => {
      const next = c ?? 0;
      if (next !== cash) {
        await setOpeningBalances(next, card);
        undoToast(`${t('ledger.opening')} · ${formatAed(next)}`, t('common.undo'), () => void setOpeningBalances(cash, card));
      }
      onClose();
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('ledger.opening')}>
      {locked ? (
        <Stack gap={6} data-opening="locked">
          <Text fz={28} lh={1.1}>
            <Money fils={cash} display />
          </Text>
          <Text size="sm" c="dimmed">
            {t('ledger.cashStartLocked')}
          </Text>
        </Stack>
      ) : (
        <Stack data-opening="open">
          <MoneyInput label={t('ledger.cashStart')} value={c} onChange={setC} />
          <Text size="sm" c="dimmed">
            {t('ledger.openingHint')}
          </Text>
          <Button loading={busy} onClick={save}>
            {t('common.save')}
          </Button>
        </Stack>
      )}
    </Modal>
  );
}
