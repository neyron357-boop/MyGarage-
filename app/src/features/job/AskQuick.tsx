import { ActionIcon, Skeleton, Textarea } from '@mantine/core';
import { IconMessage2 } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { usualReply } from '../../domain/askPick';
import { itemTitle } from '../../domain/items';
import { NBSP } from '../../domain/nbsp';
import { waTarget } from '../../domain/supplierWa';
import type { Ranked } from '../../domain/supplierRank';
import { shortSupplier } from '../../domain/suppliers';
import type { OrderItem } from '../../domain/types';
import { chatIdOf } from '../../domain/whatsapp';
import { PersonAvatar } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { AiMark } from '../ai/Ai';
import { replyTime, WaAvatar } from '../whatsapp/WaParts';

/** A supplier's face: its WhatsApp picture, else its initials. */
export function AskFace({ r, size }: { r: Pick<Ranked, 'supplier' | 'chat'>; size: number }) {
  const chat = r.chat ?? chatIdOf(r.supplier.phone);
  return chat ? <WaAvatar id={chat} name={r.supplier.name} size={size} /> : <PersonAvatar name={r.supplier.name} size={size} />;
}

/** The request's words, to read and put right before they go. `onWords` empty — the app's own again. */
export function AskWords({ text, onWords }: { text: string; onWords: (t: string) => void }) {
  const { t } = useTranslation();
  return <Textarea autosize minRows={4} maxRows={9} value={text} onChange={(e) => onWords(e.currentTarget.value)} aria-label={t('ask.textTitle')} data-ask-words />;
}

/** So many of the parts by name; the rest — «ещё N». */
const NAMES = 3;

/**
 * «Спросить цену» as it opens (v1.157, the owner's №32: «Одна кнопка»): the parts with no price yet and the best three not asked about them
 * — faces, names, how fast each answers. A tap on a face — without him; the sign by the parts — the words that go; everything else is
 * behind «Другие».
 */
export function AskQuick({ parts, lang, note, faces, on, onFace, ai, text, onWords, unclear, onMore }: {
  parts: OrderItem[];
  lang: 'en' | 'ru';
  /** What of the others («на остальные 2 цена уже есть»), the photos going with it. */
  note: string;
  /** None — being picked. */
  faces?: Ranked[];
  on: ReadonlySet<string>;
  onFace: (r: Ranked) => void;
  ai: boolean;
  text: string;
  onWords: (t: string) => void;
  /** What to put right in his words (v1.164.1) — under them: on a small phone, or over the keyboard, a line by the button was not seen. */
  unclear?: ReactNode;
  onMore: () => void;
}) {
  const { t } = useTranslation();
  const [words, setWords] = useState(false);
  const shown = parts.length > NAMES + 1 ? parts.slice(0, NAMES) : parts;
  const under = (r: Ranked) => {
    if (waTarget(r.supplier).state === 'none') return t('ask.noWaShort');
    const min = usualReply(r.know?.seen);
    if (min !== undefined) return `~${replyTime(t, min)}`.replace(/ /g, NBSP);
    return r.why.some((w) => w.kind === 'sold' || w.kind === 'boughtFor') || r.use.jobs || r.use.papers ? t('ask.boughtBefore') : '';
  };
  return (
    <div className="ask-quick" data-ask-quick>
      <div className="ask-quick-parts">
        <div className="ask-quick-names" data-one={parts.length === 1 || undefined}>
          {!parts.length && <Skeleton height={20} width="60%" radius="xl" my={4} />}
          {shown.map((i) => (
            <span key={i.id} className="ask-quick-name" data-ask-quick-part={i.id}>
              {itemTitle(i, lang)}
              {i.qty !== 1 && <span className="ask-quick-qty tnum">{`${NBSP}×${NBSP}${i.qty}`}</span>}
            </span>
          ))}
          {parts.length > shown.length && (
            <button type="button" className="ask-quick-rest" onClick={onMore} data-ask-quick-rest>
              {t('ask.partsMore', { n: parts.length - shown.length })}
            </button>
          )}
          {note && <span className="ask-quick-note">{note}</span>}
        </div>
        <ActionIcon size={44} radius="xl" variant="subtle" color="gray" aria-label={t('ask.textTitle')} aria-expanded={words} disabled={!text} onClick={() => (haptic('selection'), setWords((x) => !x))} data-ask-words-open>
          <IconMessage2 size={22} stroke={1.8} />
        </ActionIcon>
      </div>
      <Fold open={words}>
        <div className="ask-quick-words">{words && <AskWords text={text} onWords={onWords} />}</div>
      </Fold>
      {unclear}
      {faces ? (
        <div className="ask-quick-faces" data-n={faces.length}>
          {faces.map((r) => (
            <button key={r.supplier.id} type="button" className="ask-quick-face" aria-pressed={on.has(r.supplier.id)} onClick={() => onFace(r)} data-ask-face={r.supplier.id} data-no-wa={waTarget(r.supplier).state === 'none' || undefined}>
              <AskFace r={r} size={60} />
              <span className="ask-quick-who">{shortSupplier(r.supplier.name)}</span>
              <span className="ask-quick-when tnum">{under(r)}</span>
            </button>
          ))}
        </div>
      ) : (
        <div className="ask-quick-faces" aria-busy data-ask-quick-wait>
          {[0, 1, 2].map((k) => (
            <span key={k} className="ask-quick-face" aria-hidden>
              <Skeleton circle height={60} />
              <Skeleton height={14} width={72} radius="xl" mt={10} />
            </span>
          ))}
          {ai && (
            <span className="ask-ai-busy" data-ask-ai-busy>
              <AiMark size={16} busy />
              {t('ask.aiPicking')}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
