import { ActionIcon, Loader } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCopy, IconLanguage, IconX } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { aiOn, aiTranslate } from '../services/ai';
import { copyText } from './clipboard';
import { DeskMenu } from './desk';

/*
 * Any text into Russian by a right click (v1.80, the owner's note #59: «добавить правой кнопки мыши опцию автоперевод текста на русский
 * язык, любого сообщения и текста»). On a PC, text selected anywhere in the app and right-clicked — where nothing has a menu of its own
 * (a chat's message has: its «Перевести на русский», a screen's link has its own) and not in a field (the browser's own there) — a menu:
 * «Копировать», «Перевести на русский»; the translation by the garage's AI in a card at the pointer, copied with a click. Nothing is kept:
 * the words and their translation live in the card while it is open.
 */

type At = { x: number; y: number };
type Card = { at: At; text: string; state: 'busy' | 'done' | 'failed'; out?: string };

const CARD_W = 380;

export function SelectionTranslate() {
  const { t } = useTranslation();
  const [menu, setMenu] = useState<{ at: At; text: string } | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const on = (e: MouseEvent) => {
      // a menu of its own (a chat's message, a link to a screen) or a field — theirs
      if (e.defaultPrevented) return;
      const el = e.target as Element | null;
      if (el?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-sel-translate]')) return;
      const text = (window.getSelection()?.toString() ?? '').replace(/\s+\n/g, '\n').trim();
      if (!text || text.length > 4000 || !/\p{L}/u.test(text)) return;
      e.preventDefault();
      setMenu({ at: { x: e.clientX, y: e.clientY }, text });
    };
    window.addEventListener('contextmenu', on);
    return () => window.removeEventListener('contextmenu', on);
  }, []);

  // Escape, or a click outside — the card goes.
  useEffect(() => {
    if (!card) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setCard(null);
    const down = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setCard(null);
    window.addEventListener('keydown', key, true);
    window.addEventListener('mousedown', down, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('mousedown', down, true);
    };
  }, [card]);

  const translate = async (m: { at: At; text: string }) => {
    setCard({ ...m, state: 'busy' });
    const r = await aiTranslate(m.text, 'ru');
    setCard((c) => (c && c.text === m.text ? { ...c, state: r?.text ? 'done' : 'failed', out: r?.text?.trim() } : c));
  };
  const copied = (text: string) => void copyText(text).then((ok) => ok && notifications.show({ color: 'green', message: t('common.copied') }));

  const left = card ? Math.max(8, Math.min(card.at.x, window.innerWidth - CARD_W - 8)) : 0;
  const below = card ? card.at.y + 12 : 0;
  const up = card ? below > window.innerHeight * 0.6 : false;
  return (
    <>
      <DeskMenu
        at={menu?.at ?? null}
        onClose={() => setMenu(null)}
        label={t('selTr.menu')}
        items={[
          { key: 'copy', label: t('common.copy'), icon: IconCopy, onClick: () => menu && copied(menu.text) },
          ...(aiOn() ? [{ key: 'ru', label: t('wa.translateRu'), icon: IconLanguage, onClick: () => menu && void translate(menu) }] : []),
        ]}
      />
      {card &&
        createPortal(
          <div
            ref={box}
            className="sel-tr"
            role="dialog"
            aria-label={t('selTr.title')}
            data-sel-translate={card.state}
            style={{ left, width: CARD_W, ...(up ? { bottom: window.innerHeight - card.at.y + 12 } : { top: below }) }}
          >
            <div className="sel-tr-head">
              <IconLanguage size={16} stroke={2} aria-hidden />
              <span className="sel-tr-title">{t('selTr.title')}</span>
              {card.state === 'done' && card.out && (
                <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('common.copy')} onClick={() => copied(card.out!)} data-sel-tr-copy>
                  <IconCopy size={16} stroke={1.9} />
                </ActionIcon>
              )}
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t('common.close')} onClick={() => setCard(null)}>
                <IconX size={16} stroke={1.9} />
              </ActionIcon>
            </div>
            <div className="sel-tr-body" data-sel-tr-out>
              {card.state === 'busy' ? (
                <span className="sel-tr-busy">
                  <Loader size={14} />
                  {t('wa.translating')}
                </span>
              ) : card.state === 'failed' ? (
                <span className="sel-tr-failed">{t('selTr.failed')}</span>
              ) : (
                card.out
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
