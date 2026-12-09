import { Button, Group, Modal, Stack, TextInput } from '@mantine/core';
import { IconChevronRight, IconCircle, IconCircleCheckFilled, IconTrash } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { circleTitle, cleanTitle, nextUntitled, titleLines, TITLE_MAX, untitledCircles } from '../../domain/circleTitle';
import { itemTitle } from '../../domain/items';
import type { JobNote, Lang, OrderItem } from '../../domain/types';
import { setCircleTitle } from '../../services/notes';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { NoteCircle } from './CircleNote';

/**
 * A round video's title (v1.59, the owner: «в заметках — чтобы быстро-быстро снимал, а заголовки потом добавлял»): the circle on
 * top (it plays, to recall what it shows), the job's lines — a tap titles it with one, or words typed. Opened on a circle without
 * a title, it goes on to the next one without a title (the one after it, then those before) until each has one or «Дальше» passes
 * them; opened on a titled one — that one only. The title goes to the customer's page (domain/clientPage.ts).
 */
export function CircleTitleSheet({ opened, id, notes, lines, lang, onId, onClose }: { opened: boolean; id: string | null; notes: JobNote[]; lines: OrderItem[]; lang: Lang; onId: (id: string) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const { run } = useAction();
  // The circle shown — kept while the sheet slides out.
  const held = useRef(id);
  if (id) held.current = id;
  const n = notes.find((x) => x.id === held.current);
  const choices = useMemo(() => titleLines(lines), [lines]);
  const [typed, setTyped] = useState('');
  // This round's circles titled or passed over (the notes come back changed a moment later).
  const passed = useRef(new Set<string>());
  const [round, setRound] = useState(false);
  useEffect(() => {
    if (!opened) return;
    passed.current = new Set();
    setRound(!!n && !n.title && !n.titleLine);
    // (the circle it opened on)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  useEffect(() => {
    if (!id) return;
    const x = notes.find((m) => m.id === id);
    setTyped(x && !x.titleLine ? (x.title ?? '') : '');
    // (each circle as it comes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (!n) return <Modal opened={false} onClose={onClose} />;
  const others = untitledCircles(notes).filter((x) => x.id !== n.id && !passed.current.has(x.id));
  const now = circleTitle(n, lines, lang);
  const words = cleanTitle(typed);
  const after = (done: string) => {
    passed.current.add(done);
    const next = round ? nextUntitled(notes, done, passed.current) : undefined;
    if (next) onId(next.id);
    else onClose();
  };
  const save = (to: { title: string; line?: string } | null) =>
    run(async () => {
      await setCircleTitle(n.id, to);
      haptic(to ? 'success' : 'selection');
      after(n.id);
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('circleTitle.title')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" data-circle-title-sheet={n.id} key={n.id}>
        <div className="circle-title-face">
          <NoteCircle id={n.mediaId!} seconds={n.seconds} consumeClick={() => false} />
        </div>
        {choices.length > 0 && (
          <div>
            <div className="group-title">{t('circleTitle.lines')}</div>
            <div className="ios-group">
              {choices.map((i) => {
                const on = n.titleLine === i.id;
                const name = itemTitle(i, lang);
                return (
                  <button key={i.id} type="button" className="ask-row" aria-pressed={on} onClick={() => void save({ title: name, line: i.id })} data-title-line={i.id}>
                    {on ? <IconCircleCheckFilled size={22} className="ask-check" data-on aria-hidden /> : <IconCircle size={22} stroke={1.6} className="ask-check" aria-hidden />}
                    <span className="ask-row-name">{name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <TextInput
          value={typed}
          onChange={(e) => setTyped(e.currentTarget.value)}
          placeholder={t('circleTitle.own')}
          aria-label={t('circleTitle.own')}
          maxLength={TITLE_MAX}
          enterKeyHint={round && others.length ? 'next' : 'done'}
          autoFocus={!choices.length}
          data-autofocus={!choices.length || undefined}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !words) return;
            e.preventDefault();
            void save({ title: words });
          }}
          data-circle-title-input
        />
        {words && words !== (n.titleLine ? '' : (n.title ?? '')) && (
          <Button fullWidth size="lg" onClick={() => void save({ title: words })} data-circle-title-save>
            {t('common.save')}
          </Button>
        )}
        {(now || (round && others.length > 0)) && (
          <Group justify="space-between" wrap="nowrap">
            {now ? (
              <Button variant="subtle" color="red" leftSection={<IconTrash size={18} />} onClick={() => void save(null)} data-circle-title-remove>
                {t('circleTitle.remove')}
              </Button>
            ) : (
              <span />
            )}
            {round && others.length > 0 && (
              <Button variant="subtle" rightSection={<IconChevronRight size={18} />} onClick={() => after(n.id)} data-circle-title-skip>
                {t('circleTitle.skip', { n: others.length })}
              </Button>
            )}
          </Group>
        )}
      </Stack>
    </Modal>
  );
}
