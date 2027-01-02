import { Button, Group, Loader, Modal, Stack, Text, Textarea } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBrandWhatsapp, IconCopy } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { gistIn, gistOf } from '../../domain/heardGist';
import type { JobNote, Lang } from '../../domain/types';
import { AppError } from '../../services/errors';
import { gistFor, sendWords } from '../../services/heardGist';
import { waCan } from '../../services/whatsapp';
import { copyText } from '../../ui/clipboard';
import { ScrollTabs } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { ChatPicker } from '../whatsapp/ChatPicker';

/**
 * v1.169 (№12): the point of a recorded talk as words to copy or send — in the device's language first, the other a tap away; put right
 * here before it goes (the note itself does not change).
 */
export function HeardTextSheet({ opened, onClose, note, onDone }: { opened: boolean; onClose: () => void; note: JobNote | null; onDone?: () => void }) {
  const { t } = useTranslation();
  const own = useLang();
  const { run, busy } = useAction({ exclusive: true });
  const [lang, setLang] = useState<Lang>(own);
  const [text, setText] = useState('');
  const [state, setState] = useState<'ready' | 'wait' | 'none'>('ready');
  const [chat, setChat] = useState(false);
  // What was put right by hand, by language: back to it — as it was left.
  const mine = useRef<Partial<Record<Lang, string>>>({});
  // (on closing: the next one opens in this device's language at once)
  useEffect(() => {
    if (opened) return;
    mine.current = {};
    setLang(own);
  }, [opened, own]);
  useEffect(() => {
    const h = note?.heardText;
    if (!opened || !note || !h) return undefined;
    const ready = mine.current[lang] ?? gistIn(h, lang);
    setText(ready ?? '');
    setState(ready === undefined ? 'wait' : 'ready');
    if (ready !== undefined) return undefined;
    let alive = true;
    void gistFor(note, lang).then((said) => {
      if (!alive) return;
      // (no AI now — the words as they are, and it says so)
      if (said) mine.current[lang] = said;
      setText(said ?? gistOf(h));
      setState(said ? 'ready' : 'none');
    });
    return () => {
      alive = false;
    };
  }, [opened, note?.id, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = () => {
    haptic('success');
    onClose();
    onDone?.();
  };
  const copy = () =>
    run(async () => {
      if (!(await copyText(text.trim()))) throw new AppError('err.copy');
      finish();
    }, 'notes.copied');
  const send = (to: { chat: string; name?: string }) =>
    void run(async () => {
      await sendWords(text, to);
      setChat(false);
      finish();
      notifications.show({ color: 'green', message: t('notes.forwarded', { n: 1, to: to.name || '' }) });
    });
  const empty = !text.trim() || state === 'wait';
  return (
    <>
      <Modal opened={opened} onClose={onClose} title={t('notes.gist')}>
        <Stack gap="md" data-heard-gist={state}>
          <ScrollTabs segmented mb="0" value={lang} onChange={(v) => setLang(v as Lang)} items={[{ value: 'ru', label: 'Русский' }, { value: 'en', label: 'English' }]} />
          <Textarea
            aria-label={t('notes.gist')}
            value={text}
            onChange={(e) => {
              mine.current[lang] = e.currentTarget.value;
              setText(e.currentTarget.value);
            }}
            autosize
            minRows={4}
            maxRows={12}
            disabled={state === 'wait'}
            rightSection={state === 'wait' ? <Loader size={18} /> : undefined}
            data-heard-gist-text
          />
          {state === 'none' && (
            <Text size="sm" c="orange">
              {t('notes.gistNoAi')}
            </Text>
          )}
          <Group grow gap="sm">
            <Button variant="default" leftSection={<IconCopy size={18} />} disabled={empty} onClick={() => void copy()} data-heard-gist-copy>
              {t('notes.copy')}
            </Button>
            {waCan() && (
              <Button leftSection={<IconBrandWhatsapp size={18} />} disabled={empty || busy} onClick={() => setChat(true)} data-heard-gist-send>
                WhatsApp
              </Button>
            )}
          </Group>
        </Stack>
      </Modal>
      <LazySheet opened={chat}>{(o) => <ChatPicker opened={o} onClose={() => setChat(false)} onPick={send} kind="person" title={t('notes.toWa')} confirmLabel={t('wa.forward')} />}</LazySheet>
    </>
  );
}
