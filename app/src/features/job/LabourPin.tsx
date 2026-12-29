import { Button, Modal, Stack, TextInput } from '@mantine/core';
import { IconPlus, IconTool, IconX } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { workSaid } from '../../domain/labourName';
import type { Lang } from '../../domain/types';
import { enteredPrice, priceFromEntered, rateFor, vatModeOf } from '../../domain/vat';
import { tFor } from '../../i18n';
import { aiAfterLine, aiOn } from '../../services/ai';
import { addLabour } from '../../services/estimate';
import { removeLines, syncStage } from '../../services/flow';
import { keepLabour, labourPreview, type LabourPreview } from '../../services/labourLine';
import type { OrderBundle } from '../../services/orders';
import { ListRow, MoneyInput, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { useKeepTyped } from '../../ui/keepTyped';
import { AiMark } from '../ai/Ai';
import { LabourHow } from './LabourHow';
import { forgetSuggestions } from './LineSheet';

/*
 * The labour charge's own place under the job's lines (v1.129, the owner's note №150: «в подсказках вообще не должно быть labour charge,
 * его закрепи под всеми позициями по умолчанию… но также возможность его убрать, потому что бывает работы без оплаты труда»). Nothing is
 * written while it is only the place: no line, no sum, no «no price». The first part brings the charge itself (v0.90) and it takes the
 * place's; parts brought by the customer — a tap, what the work is, and the price comes of those words (the price list, the history, the
 * AI), as it is typed.
 */

/** The place: what it is, «Описать», × — not on this job (with «Отменить»). */
export function LabourPin({ orderId, docLang, marked, onOpen }: { orderId: string; docLang: Lang; marked: boolean; onOpen: () => void }) {
  const { t } = useTranslation();
  const { run } = useAction();
  return (
    <ListRow
      onClick={onOpen}
      left={
        <span className="labour-pin-left">
          {marked && (
            <span className="line-mark" aria-hidden>
              <span className="line-mark-none" />
            </span>
          )}
          <span className="kind-thumb" data-kind="labor" aria-hidden>
            <IconTool size={20} stroke={1.8} />
          </span>
        </span>
      }
      title={
        <span className="labour-pin-name" data-labour-pin>
          {tFor(docLang)('job.labourPin.name')}
        </span>
      }
      right={
        <span className="labour-pin-right">
          <button
            type="button"
            className="price-add labour-pin-add"
            aria-label={t('job.labourPin.describe')}
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
            data-labour-describe
          >
            <IconPlus size={15} stroke={2.6} aria-hidden />
            <span className="labour-pin-word">{t('job.labourPin.describe')}</span>
          </button>
          <button
            type="button"
            className="labour-pin-x"
            aria-label={t('job.labourPin.off')}
            title={t('job.labourPin.off')}
            onClick={(e) => {
              e.stopPropagation();
              void run(async () => {
                await keepLabour(orderId, false);
                haptic('light');
                undoToast(t('job.labourGone'), t('common.undo'), () => void run(() => keepLabour(orderId, true)));
              });
            }}
            data-labour-off
          >
            <IconX size={18} stroke={2.2} aria-hidden />
          </button>
        </span>
      }
    />
  );
}

/** What the work is — and its price as it is typed. */
export function LabourSheet({ b, group, opened, onClose }: { b: OrderBundle; group?: string; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [text, setText] = useState('');
  // The price typed by hand; not typed — the app's own (it follows the words).
  const [own, setOwn] = useState<number>();
  const [touched, setTouched] = useState(false);
  const [seen, setSeen] = useState<LabourPreview & { of: string }>();
  useEffect(() => {
    if (!opened) return;
    setText('');
    setOwn(undefined);
    setTouched(false);
    setSeen(undefined);
  }, [opened]);
  const said = workSaid(text);
  useEffect(() => {
    if (!opened) return;
    let live = true;
    const wait = setTimeout(
      () =>
        void labourPreview(b.order.id, said, group).then(
          (x) => live && setSeen({ ...x, of: said }),
          () => undefined,
        ),
      180,
    );
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [opened, said, group, b.order.id, b.items]);
  const rate = b.settings.vatRateBp;
  const mode = vatModeOf(undefined, b.settings.pricesIncludeVat);
  const guess = seen?.guess;
  const auto = guess ? enteredPrice({ unitPriceFils: guess.fils, unitGrossFils: guess.gross }, rate, mode) : undefined;
  const byHand = touched && own !== undefined;
  const { close, outside, ask } = useKeepTyped(opened && !busy && (!!text.trim() || byHand), onClose);
  // Nothing said, no parts and no price — nothing to put.
  const empty = !said && !byHand && !guess;
  const save = () => {
    if (empty || busy) return;
    // The price cleared, or not a sum: the app's own is shown first, then added — nothing goes that was not seen.
    if (touched && own === undefined) return setTouched(false);
    void run(async () => {
      const price = byHand ? { ...priceFromEntered(own!, rate, mode), vatRateBp: rateFor(mode, rate), ...(own === 0 ? { zeroByHand: true as const } : {}) } : undefined;
      const item = await addLabour(b.order.id, { text, group, price });
      onClose();
      haptic('success');
      await syncStage(b.order.id);
      forgetSuggestions();
      aiAfterLine(item.id);
      undoToast(
        t('job.addedLine', { name: item.titleRu || item.titleEn || '' }),
        t('common.undo'),
        () =>
          void run(async () => {
            await removeLines([item.id]);
            await keepLabour(b.order.id, true);
            await syncStage(b.order.id);
          }),
      );
    });
  };
  return (
    <Modal opened={opened} onClose={close} closeOnClickOutside={outside} title={t('job.labourPin.title')} classNames={{ content: 'sheet-grouped' }}>
      {ask}
      <Stack
        gap="md"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || (e.nativeEvent as KeyboardEvent).isComposing || (e.target as HTMLElement).tagName !== 'INPUT') return;
          e.preventDefault();
          save();
        }}
        data-labour-sheet
      >
        <TextInput
          label={t('job.labourPin.what')}
          placeholder={t('job.labourPin.example')}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          autoCapitalize="characters"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={160}
          data-autofocus
          data-labour-what
        />
        <MoneyInput
          label={`${t('price.word')} · ${t(mode === 'incl' ? 'price.withVat' : 'qi.sumNoVat')}`}
          value={touched ? own : auto}
          onChange={(f) => {
            setTouched(true);
            setOwn(f);
          }}
        />
        {!byHand && guess && <LabourHow g={guess} />}
        {!byHand && !!said && seen?.of === said && seen.asks && aiOn() && (
          <span className="labour-pin-ai" data-labour-asks>
            <AiMark size={16} />
            {t('job.labourPin.byAi')}
          </span>
        )}
        <div className="sheet-footer">
          <Button fullWidth size="lg" disabled={empty} loading={busy} onMouseDown={(e) => e.preventDefault()} onClick={save} data-labour-save>
            {t('common.add')}
          </Button>
        </div>
      </Stack>
    </Modal>
  );
}
