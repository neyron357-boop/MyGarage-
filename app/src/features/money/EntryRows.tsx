import { ActionIcon } from '@mantine/core';
import { IconCategory, IconChevronDown, IconChevronRight, IconReceipt2, IconX } from '@tabler/icons-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { catInline, expenseCatName, type CatGuess } from '../../domain/expenseCats';
import { formatAed } from '../../domain/money';
import type { ExpenseCategory } from '../../domain/types';
import { CaptureButton } from '../../ui/CaptureButton';
import { undoToast } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useLang } from '../../ui/hooks';
import { PhotoViewer } from '../../ui/PhotoViewer';
import { AiMark } from '../ai/Ai';
import { CatIcon } from './CatIcon';

/*
 * The new entry's questions as calm rows of one kind (v1.147, the owner 31/12: «Номер 13 вариант 2» — «Одна строка», «Номер 14 вариант 1» —
 * «Как в банке»): the day, how it was paid, the receipt, the category. A row says what is taken now and why; a tap opens it in its place.
 */

/**
 * A row: its symbol in a round, what is taken, a word under it, what is on the right. The whole of it is the button; one with nothing to open
 * (v1.163: whom a credit was paid to) — only said. `open` — its arrow is turned up.
 */
export function EntryLine({ icon, title, sub, warn, on, right, open, onClick, ...rest }: { icon: ReactNode; title: ReactNode; sub?: ReactNode; /** The word under it is a warning. */ warn?: boolean; /** Its symbol on the ink: taken. */ on?: boolean; right?: ReactNode; open?: boolean; onClick?: () => void } & { [k: `data-${string}`]: string | number | undefined }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag className="entry-line" {...(onClick ? { type: 'button' as const, 'aria-expanded': open, onClick } : {})} {...rest}>
      <span className="entry-ic" data-on={on || undefined}>
        {icon}
      </span>
      <span className="entry-words">
        <span className="entry-name">{title}</span>
        {sub && (
          <span className="entry-sub tnum" data-warn={warn || undefined}>
            {sub}
          </span>
        )}
      </span>
      {right ?? (onClick && <IconChevronRight className="entry-go" size={18} stroke={2} aria-hidden />)}
    </Tag>
  );
}

/** The receipt: «Снять»; taken — its small picture (a tap — to look at it) and «×» with «Отменить». */
export function ReceiptRow({ file, onChange }: { file?: File; onChange: (f: File | undefined) => void }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string>();
  const [view, setView] = useState(false);
  useEffect(() => {
    if (!file) return setUrl(undefined);
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const drop = () => {
    haptic('light');
    onChange(undefined);
    undoToast(t('ledger.receiptDropped'), t('common.undo'), () => onChange(file));
  };
  return (
    <div className="entry-line" data-receipt-row={file ? 'on' : 'off'}>
      {file ? (
        <button type="button" className="entry-shot" aria-label={t('ledger.receiptView')} onClick={() => setView(true)} data-receipt-shot>
          {url && <img src={url} alt="" />}
        </button>
      ) : (
        <span className="entry-ic">
          <IconReceipt2 size={20} stroke={2} aria-hidden />
        </span>
      )}
      <span className="entry-words">
        <span className="entry-name">{t('slot.receipt')}</span>
      </span>
      {file ? (
        <ActionIcon variant="transparent" color="gray" size={44} radius="xl" aria-label={t('ledger.receiptDrop')} onClick={drop} data-receipt-drop>
          <IconX size={18} stroke={2} />
        </ActionIcon>
      ) : (
        <CaptureButton variant="light" color="gray" radius="xl" leftSection={null} className="entry-act" onFiles={(f) => onChange(f[0])} data-receipt-tile>
          {t('ledger.receiptTake')}
        </CaptureButton>
      )}
      {view && url && <PhotoViewer items={[{ id: 'entry-receipt', title: t('slot.receipt'), src: url }]} index={0} onIndex={() => undefined} onClose={() => setView(false)} />}
    </div>
  );
}

/**
 * The category in one row: the one taken and why («60.00 обычно топливо»), «Другая» opens them all in their place, in the order they
 * always have. None known — «ИИ сам» when the garage's AI is there (it asks what for), else «Выбрать».
 */
export function CategoryRow({
  cats,
  cat,
  why,
  sub: given,
  said,
  amountFils,
  ai,
  open,
  onOpen,
  onPick,
}: {
  cats: ExpenseCategory[];
  cat?: ExpenseCategory;
  /** Offered by the app — by what; none — picked by hand. */
  why?: CatGuess['by'] | 'receipt';
  /** v1.163: what is said under it instead (a recorded expense: the AI picked it). */
  sub?: ReactNode;
  said?: { note: string; vendor: string };
  amountFils?: number;
  /** The garage's AI may sort it: `on` — it will (nothing picked), `ready` — it knows what for. */
  ai?: { on: boolean; ready: boolean };
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Undefined — «ИИ сам». */
  onPick: (c: ExpenseCategory | undefined) => void;
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const name = cat && expenseCatName(cat, lang);
  const own = !cat
    ? ai?.on
      ? t(ai.ready ? 'ledger.catAiLater' : 'ledger.catAiAsk')
      : undefined
    : why === 'sum'
      ? t('ledger.catSum', { sum: formatAed(amountFils ?? 0, lang, false), cat: catInline(name!) })
      : why === 'receipt'
        ? t('ledger.catReceipt')
        : why
          ? t('ledger.catWas', { what: said?.[why].trim() })
          : undefined;
  const sub = given === undefined ? own : given;
  const pick = (c: ExpenseCategory | undefined) => {
    onPick(c);
    onOpen(false);
  };
  // Opened, the last rows of them stood under the sheet's button: the row goes up to the sheet's head (once it is unfolded).
  const block = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const el = block.current;
      const foot = el?.closest('.mantine-Modal-content')?.querySelector('.sheet-footer');
      if (el && foot && el.getBoundingClientRect().bottom > foot.getBoundingClientRect().top) el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }, 260);
    return () => window.clearTimeout(timer);
  }, [open]);
  return (
    <div className="entry-block" ref={block}>
      <EntryLine
        icon={cat ? <CatIcon category={cat} /> : ai?.on ? <AiMark size={20} /> : <IconCategory size={20} stroke={2} aria-hidden />}
        on={!!cat}
        title={name ?? t(ai?.on ? 'ledger.catAuto' : 'expense.category')}
        sub={sub}
        open={open}
        onClick={() => onOpen(!open)}
        data-cat-row={cat?.code ?? (ai?.on ? 'ai' : 'none')}
        data-cat-guess={cat ? why : undefined}
        right={
          <span className="entry-act">
            {t(cat ? 'ledger.catOther' : 'ledger.catPick')}
            <IconChevronDown size={16} stroke={2.2} aria-hidden data-turned={open || undefined} />
          </span>
        }
      />
      <Fold open={open} lazy>
        <div className="chip-row wrap entry-cats">
          {ai && (
            <button type="button" className="chip" data-active={ai.on} data-cat-ai={ai.on ? 'on' : 'off'} onClick={() => pick(undefined)}>
              <AiMark size={16} />
              {t('ledger.catAuto')}
            </button>
          )}
          {cats.map((c) => (
            <button key={c.id} type="button" className="chip" data-active={cat?.id === c.id} data-cat={c.code} onClick={() => pick(c)}>
              {expenseCatName(c, lang)}
            </button>
          ))}
        </div>
      </Fold>
    </div>
  );
}
