import { ActionIcon, Button, Group, Modal, Skeleton, Stack, Text } from '@mantine/core';
import { IconAlertTriangle, IconBrandWhatsapp, IconFileTypePdf, IconSend, IconShare } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { profitShare, type OwnerGap } from '../../domain/ownerCheck';
import { waAutoOf, type WaTarget } from '../../domain/waAuto';
import { openPdf } from '../../services/documents';
import type { OrderBundle } from '../../services/orders';
import { askOwnerCheck, keepSharedOwnerCheck, ownerCheckFile, type OwnerCheckFile } from '../../services/ownerCheck';
import { saveWaAuto } from '../../services/waAuto';
import { waReady } from '../../services/whatsapp';
import { ListRow, Money } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { downloadFile } from '../../ui/share';
import { useWaSel } from '../../ui/waSel';
import { ChatPicker } from '../whatsapp/ChatPicker';

/** How many of the lines that make the profit untrue stand by name; the rest — behind «Ещё N». */
const SHOWN = 3;

/**
 * The job for the owner to check (v0.82; v1.153, the owner 31/12: «Номер 20 вариант 1» — «Одна цифра»): the profit without VAT, large, and
 * its part of what the customer pays; under it what it is made of. A line that makes it untrue — bought, its cost not entered; no price —
 * stands by its name, a tap leads to its price. «Отправить» — the PDF with the message to the owner's chat (picked here the first time)
 * through «Проверить и отправить», where the words are put right; the PDF and the share sheet — signs beside it. With VAT it is all in
 * the PDF and in the message.
 */
export function OwnerCheckSheet({ b, opened, onClose, onLine }: { b: OrderBundle; opened: boolean; onClose: () => void; /** The line's price; none — the job is locked or done, the lines are only named. */ onLine?: (itemId: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [made, setMade] = useState<OwnerCheckFile>();
  const ready = useWaSel(waReady);
  const owner = waAutoOf(b.settings.waAuto).boss.to;
  const [picking, setPicking] = useState(false);
  const [all, setAll] = useState(false);
  const { run, busy } = useAction({ exclusive: true });
  useEffect(() => {
    if (!opened) return;
    let alive = true;
    setMade(undefined);
    void ownerCheckFile(b.order.id, lang).then((m) => alive && setMade(m));
    return () => {
      alive = false;
    };
    // Made again when the job changes while it is open.
  }, [opened, b, lang]);
  const file = made ? new File([made.pdf.blob], made.pdf.filename, { type: 'application/pdf' }) : undefined;
  const toOwner = (to: WaTarget) =>
    run(async () => {
      if (!made) return;
      await askOwnerCheck(b, made, to);
      haptic('light');
      onClose();
    });
  // The owner's chat picked here: the boss of the automation from now on — its reports stay as they were set.
  const pickOwner = (to: WaTarget) => {
    void saveWaAuto('boss', b.settings.waAuto?.boss?.on === undefined ? { to, on: false } : { to });
    void toOwner(to);
  };
  // The share sheet: the PDF and the words together (the phone's own WhatsApp); a PC — the PDF saved.
  const share = () => {
    if (!file || !made) return;
    const data = { files: [file], text: made.text };
    if (typeof navigator.canShare === 'function' && navigator.canShare(data))
      void navigator.share(data).then(
        () => keepSharedOwnerCheck(b.order.id, made.check),
        (e: unknown) => (e as Error)?.name !== 'AbortError' && downloadFile(file),
      );
    else downloadFile(file);
  };
  const c = made?.check;
  const part = c && profitShare(c);
  const gaps = c ? (all || c.gaps.length <= SHOWN ? c.gaps : c.gaps.slice(0, SHOWN)) : [];
  const lacks = (g: OwnerGap) => t(`ownerCheck.gap.${g.what === 'cost' && c?.tooHigh ? 'costHigh' : g.what}`);
  return (
    <Modal opened={opened} onClose={onClose} title={t('ownerCheck.title')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md">
        {c ? (
          <div className="owner-one" data-owner-check>
            <div className="owner-one-label">{t('ownerCheck.profitNet')}</div>
            <div className="owner-one-sum" data-tone={c.profit.net >= 0 ? 'good' : 'bad'}>
              <Money fils={c.profit.net} display bare />
              {part !== undefined && (
                <span className="owner-one-part" data-owner-share>
                  {part}&nbsp;%
                </span>
              )}
            </div>
            <div className="owner-one-of">
              <span>
                <Money fils={c.sale.net} fw={400} bare /> {t('ownerCheck.ofClient')}
              </span>{' '}
              <span>
                − <Money fils={c.buy.net} fw={400} bare /> {t('ownerCheck.ofSpent')}
              </span>
            </div>
          </div>
        ) : (
          <Skeleton height={104} radius="lg" />
        )}
        {gaps.length > 0 && (
          <div className="ios-group" data-owner-gaps>
            {gaps.map((g) => (
              <div key={g.itemId} data-owner-gap={g.what}>
                <ListRow
                  left={<IconAlertTriangle size={22} color="var(--mantine-color-orange-7)" />}
                  title={g.name}
                  subtitle={<span className="owner-one-lacks">{lacks(g)}</span>}
                  chevron={!!onLine}
                  onClick={onLine && (() => onLine(g.itemId))}
                />
              </div>
            ))}
            {c && c.gaps.length > gaps.length && (
              <button type="button" className="owner-one-more" onClick={() => setAll(true)} data-owner-gaps-more>
                {t('ownerCheck.moreGaps', { n: c.gaps.length - gaps.length })}
              </button>
            )}
          </div>
        )}
        <Stack gap={4}>
          <Group gap={10} wrap="nowrap">
            {ready ? (
              <Button size="lg" color="green" style={{ flex: 1 }} leftSection={<IconBrandWhatsapp size={22} />} loading={busy} disabled={!file} onClick={() => (owner ? void toOwner(owner) : setPicking(true))} data-owner-wa>
                {t('ownerCheck.send')}
              </Button>
            ) : (
              <Button size="lg" style={{ flex: 1 }} leftSection={<IconSend size={20} />} disabled={!file} onClick={share} data-owner-send>
                {t('ownerCheck.send')}
              </Button>
            )}
            <ActionIcon size={50} radius="xl" variant="default" aria-label={t('ownerCheck.openPdf')} title={t('ownerCheck.openPdf')} disabled={!made} onClick={() => made && void openPdf(made.pdf)} data-owner-pdf>
              <IconFileTypePdf size={22} />
            </ActionIcon>
            {ready && (
              <ActionIcon size={50} radius="xl" variant="default" aria-label={t('ownerCheck.share')} title={t('ownerCheck.share')} disabled={!file} onClick={share} data-owner-share-sheet>
                <IconShare size={22} />
              </ActionIcon>
            )}
          </Group>
          {ready && owner && (
            <Text size="xs" c="dimmed" ta="center" className="dt-clip">
              {owner.name}
            </Text>
          )}
        </Stack>
      </Stack>
      {ready && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pickOwner} kind="person" title={t('ownerCheck.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </Modal>
  );
}
