import { ActionIcon, Box, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { IconSignature, IconX } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../domain/dates';
import { paidSignatureOf, signPaidLater, type SignedOwner } from '../../services/paidSign';
import { MediaImage } from '../../ui/components';
import { bringFieldInSight } from '../../ui/fieldSight';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { useKeepTyped } from '../../ui/keepTyped';
import { SheetFor } from '../../ui/lazy';
import { SignatureBox, type SignatureHandle } from '../../ui/SignatureBox';

/*
 * The receiver's signature under a debt given back (v1.61, the owner: «кому отдаю деньги, у того надо взять подпись… подпись не
 * обязательно, просто как дополнение»): in the payment's sheet — «Подпись получателя», a tap opens the pad (closed — nothing is
 * signed, nothing asked); in the operation's sheet — the signature, or «Без подписи · Подписать» to take it later. Never orange:
 * nothing is missing without it. services/paidSign.ts keeps it.
 */

export interface SignFieldHandle {
  /** The signature drawn (the pad open and signed), else nothing. */
  blob(): Blob | undefined;
}

/** «Подпись получателя» in a sheet that gives money: closed by default, a tap opens the pad; × — no signature after all. */
export const SignField = forwardRef<SignFieldHandle, { name?: string; onChange?: (signed: boolean) => void }>(function SignField({ name, onChange }, ref) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const pad = useRef<SignatureHandle>(null);
  const signed = useRef(false);
  const said = (s: boolean) => {
    signed.current = s;
    onChange?.(s);
  };
  useImperativeHandle(ref, () => ({ blob: () => (open && signed.current && pad.current && !pad.current.isEmpty() ? pad.current.toBlob() : undefined) }), [open]);
  // The pad opened at the sheet's end stood half under its button (v1.147): up to where it can be signed, once it is unfolded.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => box.current && bringFieldInSight(box.current), 260);
    return () => window.clearTimeout(timer);
  }, [open]);
  return (
    <div data-paid-sign={open ? 'open' : 'closed'}>
      {!open && (
        <Button variant="light" color="gray" radius="xl" leftSection={<IconSignature size={18} />} onClick={() => setOpen(true)} data-paid-sign-open>
          {t('paidSign.field')}
        </Button>
      )}
      <Fold open={open}>
        {open && (
          <Box ref={box}>
            <Group justify="space-between" wrap="nowrap" mb={6}>
              <Text size="sm" fw={600} lineClamp={1}>
                {name ? t('paidSign.of', { name }) : t('paidSign.field')}
              </Text>
              <ActionIcon
                variant="subtle"
                color="gray"
                radius="xl"
                aria-label={t('paidSign.drop')}
                onClick={() => {
                  setOpen(false);
                  said(false);
                }}
                data-paid-sign-drop
              >
                <IconX size={18} />
              </ActionIcon>
            </Group>
            <SignatureBox ref={pad} height={150} onChange={(empty) => said(!empty)} />
          </Box>
        )}
      </Fold>
    </div>
  );
});

/** Under a debt given back, in its operation's sheet: the signature with when it was taken, or «Без подписи · Подписать». */
export function PaidSignLine({ owner, id, name }: { owner: SignedOwner; id: string; name?: string }) {
  const { t } = useTranslation();
  const [signing, setSigning] = useState(false);
  const sig = useLiveQuery(async () => (await paidSignatureOf(id)) ?? null, [id]);
  if (sig === undefined) return null;
  if (sig)
    return (
      <Box className="sig-shown" data-paid-signed>
        <MediaImage id={sig.id} thumb={false} h={72} w={180} radius="sm" />
        <Text size="xs" c="dimmed" mt={2}>
          {[t('paidSign.signed'), name ?? '', formatDateTime(sig.createdAt)].filter(Boolean).join(' · ')}
        </Text>
      </Box>
    );
  return (
    <>
      <Group justify="space-between" wrap="nowrap" className="surface-soft" p="sm" data-paid-unsigned>
        <Text size="sm" c="dimmed" fw={600}>
          {t('paidSign.none')}
        </Text>
        <Button variant="light" color="gray" leftSection={<IconSignature size={18} />} onClick={() => setSigning(true)} data-paid-sign-now>
          {t('paidSign.signNow')}
        </Button>
      </Group>
      <SheetFor value={signing}>{(_, o) => <PaidSignSheet opened={o} owner={owner} id={id} name={name} onClose={() => setSigning(false)} />}</SheetFor>
    </>
  );
}

/** The receiver signs later (once: a signed one stays as it was signed). */
function PaidSignSheet({ opened, owner, id, name, onClose }: { opened: boolean; owner: SignedOwner; id: string; name?: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const pad = useRef<SignatureHandle>(null);
  const [empty, setEmpty] = useState(true);
  const keep = useKeepTyped(opened && !empty, onClose);
  const save = () =>
    run(async () => {
      if (!pad.current || pad.current.isEmpty()) return;
      await signPaidLater(owner, id, pad.current.toBlob());
      haptic('success');
      onClose();
    }, 'common.saved');
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={name ? t('paidSign.of', { name }) : t('paidSign.field')}>
      {keep.ask}
      <Stack gap="md" data-paid-sign-sheet>
        <SignatureBox ref={pad} height={180} onChange={setEmpty} />
      </Stack>
      <div className="sheet-footer">
        <Button size="lg" fullWidth loading={busy} disabled={empty} onClick={() => void save()} data-paid-sign-save>
          {empty ? t('paidSign.needed') : t('common.save')}
        </Button>
      </div>
    </Modal>
  );
}
