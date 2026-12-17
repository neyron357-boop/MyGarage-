import { IconX } from '@tabler/icons-react';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { pickReplies } from '../../domain/quickReplies';
import { deskFolderOf, NO_ROLES, type WaMessage, type Who } from '../../domain/whatsapp';
import { onQuickReplies, quickReplies, quickRepliesOff, setQuickRepliesOff } from '../../services/quickReplies';
import { loadChatRoles, waStore } from '../../services/whatsapp';
import { useCalmQuery } from '../../ui/calmQuery';
import { useWaSel } from '../../ui/waSel';

const ROLE_TABLES = ['settings', 'customers', 'chatFacts'];
let seen = 0;
const tick = () => seen;
const watch = (f: () => void) =>
  onQuickReplies(() => {
    seen++;
    f();
  });

/**
 * His frequent phrases over the field (v1.93, a PC only): the few of this chat's kind that fit what was just said — a click sends it
 * as it is (his words, his language), the right button puts it in the field to change first. × — not on this computer.
 */
export function QuickReplyRow({ chatId, people, onSend, onPut }: { chatId: string; people: Map<string, Who>; onSend: (text: string) => void; onPut: (text: string) => void }) {
  const { t } = useTranslation();
  useSyncExternalStore(watch, tick);
  const roles = useCalmQuery(ROLE_TABLES, () => loadChatRoles(), []) ?? NO_ROLES;
  const chat = useWaSel((s) => s.chats.find((c) => c.id === chatId));
  // The other side's last words since ours (what a phrase would answer).
  const said = useWaSel((s) => {
    const list: WaMessage[] = s.messages[chatId] ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].me) return '';
      if (list[i].text) return list[i].text;
    }
    return '';
  });
  if (!chat || quickRepliesOff()) return null;
  const all = quickReplies(waStore().chats, people, roles);
  const shown = pickReplies(all[deskFolderOf(chat, people, roles)], { said, n: 5 });
  if (!shown.length) return null;
  return (
    <div className="wa-quick-replies fade-row" role="toolbar" aria-label={t('wa.quickReplies.title')} data-wa-quick-replies>
      {shown.map((p) => (
        <button
          key={p.text}
          type="button"
          className="wa-quick-reply tap"
          title={t('wa.quickReplies.tip')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSend(p.text)}
          onContextMenu={(e) => {
            e.preventDefault();
            onPut(p.text);
          }}
          data-wa-quick-reply
        >
          {p.text}
        </button>
      ))}
      <button type="button" className="wa-quick-off" aria-label={t('wa.quickReplies.off')} onClick={() => setQuickRepliesOff(true)} data-wa-quick-off>
        <IconX size={14} stroke={2} />
      </button>
    </div>
  );
}
