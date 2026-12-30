import { Button, Modal, Stack } from '@mantine/core';
import { IconArchive, IconArrowRight, IconFileOff, IconSignature } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { OpenMoney } from '../../domain/archiveCheck';
import { activeInvoice } from '../../domain/invoice';
import { archiveJob, cancelInvoiceAndArchive, leaveOnDebt, undoLeave } from '../../services/flow';
import type { OrderBundle } from '../../services/orders';
import { ConfirmModal, Money, undoToast } from '../../ui/components';
import { useAction } from '../../ui/hooks';
import { PaymentModal } from '../money/PaymentSheets';

/**
 * v1.139 (the audit of 30/12, №26): to the archive with money still open — said, with what can be done about it: the car on credit (the
 * payment sheet's own «В долг», with the customer's signature — the job then stands in «Долги», not in the archive), the invoice
 * cancelled (a credit note — asked first), or to the archive all the same.
 */
export function ArchiveSheet({ b, open, opened, onClose }: { b: OrderBundle; open: OpenMoney; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { run, busy } = useAction({ exclusive: true });
  const [step, setStep] = useState<'debt' | 'cancel'>();
  const said = () => undoToast(t('board.archived', { n: b.order.number }), t('common.undo'), () => void archiveJob(b.order.id, false));
  // The debt he signed stands: the car goes on it, as «Выдать в долг» of the job does.
  const leaveSigned = () =>
    void run(async () => {
      const u = await leaveOnDebt(b.order.id);
      onClose();
      undoToast(t('debt.saved'), t('common.undo'), () => void undoLeave(u));
    });
  const inv = activeInvoice(b.invoices);
  const car = [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ') || `№${b.order.number}`;
  return (
    <>
      <Modal opened={opened && !step} onClose={onClose} title={car}>
        <Stack gap="sm" data-archive-ask={open.kind}>
          <div className="archive-sum">
            <span>{t(open.kind === 'invoice' ? 'board.archiveDue' : open.kind === 'spent' ? 'board.archiveSpent' : 'board.archivePrepaid')}</span>
            <Money fils={open.fils} fw={700} />
          </div>
          {open.kind === 'invoice' && open.debt && (
            <Button size="lg" leftSection={<IconSignature size={20} />} loading={busy} onClick={() => (open.signed ? leaveSigned() : setStep('debt'))} data-archive-debt>
              {t('board.archiveOnDebt')}
            </Button>
          )}
          {(open.kind !== 'invoice' || (!open.debt && !open.cancel)) && (
            <Button size="lg" leftSection={<IconArrowRight size={20} />} onClick={() => (onClose(), navigate(`/orders/${b.order.id}`))} data-archive-open>
              {t('board.archiveOpen')}
            </Button>
          )}
          <Button
            size="lg"
            variant="default"
            loading={busy}
            leftSection={<IconArchive size={20} />}
            onClick={() =>
              void run(async () => {
                await archiveJob(b.order.id, true);
                onClose();
                said();
              })
            }
            data-archive-go
          >
            {t('board.toArchive')}
          </Button>
          {open.kind === 'invoice' && open.cancel && inv && (
            <Button size="lg" variant="subtle" color="red" leftSection={<IconFileOff size={20} />} onClick={() => setStep('cancel')} data-archive-cancel>
              {t('board.archiveCancel')}
            </Button>
          )}
        </Stack>
      </Modal>
      <ConfirmModal
        opened={opened && step === 'cancel'}
        onClose={() => setStep(undefined)}
        title={t('board.archiveCancelQ', { n: inv?.number ?? '' })}
        confirmLabel={t('board.archiveCancel')}
        color="red"
        onConfirm={() =>
          run(async () => {
            await cancelInvoiceAndArchive(b.order.id);
            onClose();
            said();
            return true;
          })
        }
      >
        {t('board.archiveCancelHint')}
      </ConfirmModal>
      {step === 'debt' && <PaymentModal b={b} way="debt" opened={opened} onClose={onClose} onGone={onClose} />}
    </>
  );
}
