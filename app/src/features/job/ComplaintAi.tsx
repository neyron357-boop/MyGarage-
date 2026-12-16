import { Button } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconLanguage, IconMicrophone, IconPlayerStopFilled } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { needsEnglish, withSaid } from '../../domain/complaint';
import { aiComplaint, aiOn } from '../../services/ai';
import { aiTrust } from '../../services/aiTrust';
import { undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useErrorText } from '../../ui/hooks';
import { canRecord, clock, FOR_AI_BITS, useRecorder } from '../../ui/recorder';
import { AiMark } from '../ai/Ai';

/**
 * The complaint said aloud (v1.55, the owner: «там, где жалоба клиента, нужно добавить голосовой ввод, чтобы я на русском всё это
 * сказал, а там всё прописано было на английском, чётко»): «Сказать» — tap, tell it in Russian (or any language), «Готово»; the
 * garage's AI writes it for the job card in English, every point on a line of its own, after what the field holds. Typed in
 * Russian — «На английский» puts the field in English (with «Отменить»). Nothing is saved here: the sheet's «Сохранить» does.
 * No server or no AI — nothing shows. Up to two minutes.
 */
export function ComplaintAi({ value, onChange, car, onBusy }: { value: string; onChange: (next: string) => void; car?: string; onBusy?: (busy: boolean) => void }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  // (v1.86, the AI audit С6: heard by the AI only — a light recording)
  const rec = useRecorder({ bits: FOR_AI_BITS });
  const [writing, setWriting] = useState(false);
  // What the field holds the moment the AI answers (typed meanwhile — kept, the English after it).
  const latest = useRef(value);
  latest.current = value;
  if (!aiOn()) return null;
  const busy = (on: boolean) => {
    setWriting(on);
    onBusy?.(on);
  };
  const write = async (said: Blob | string, replace: boolean) => {
    busy(true);
    try {
      const r = await aiComplaint(said, car);
      if (!r) {
        notifications.show({ message: t('complaintAi.none'), autoClose: 2500 });
        return;
      }
      const before = latest.current;
      onChange(withSaid(before, r.english, { replace }));
      haptic('success');
      aiTrust('complaint', 'taken');
      if (replace)
        undoToast(t('complaintAi.translated'), t('common.undo'), () => {
          onChange(before);
          aiTrust('complaint', 'undone');
        });
    } catch (e) {
      notifications.show({ color: 'red', message: errorText(e) });
    } finally {
      busy(false);
    }
  };
  const say = async () => {
    if (rec.recording) return rec.stop();
    haptic('light');
    const stop = window.setTimeout(() => rec.stop(), 120_000);
    let r: { blob: Blob; seconds: number } | null = null;
    try {
      r = await rec.start();
    } catch (e) {
      notifications.show({ color: 'red', message: errorText(e) });
    } finally {
      window.clearTimeout(stop);
    }
    if (!r || r.seconds < 0.8) return;
    await write(r.blob, false);
  };
  return (
    <div className="complaint-ai" data-complaint-ai>
      {canRecord() && (
        <Button
          size="sm"
          radius="xl"
          variant={rec.recording ? 'filled' : 'light'}
          color={rec.recording ? 'red' : 'cobalt'}
          disabled={writing}
          leftSection={rec.recording ? <IconPlayerStopFilled size={15} /> : <IconMicrophone size={18} stroke={2.1} />}
          onClick={() => void say()}
          data-complaint-say={rec.recording ? 'on' : 'off'}
        >
          {rec.recording ? t('complaintAi.listening', { time: clock(rec.seconds) }) : t('complaintAi.say')}
        </Button>
      )}
      {writing ? (
        <span className="complaint-ai-busy" role="status">
          <AiMark size={18} busy />
          {t('complaintAi.writing')}
        </span>
      ) : (
        !rec.recording &&
        needsEnglish(value) && (
          <Button size="sm" radius="xl" variant="subtle" leftSection={<IconLanguage size={18} stroke={2} />} onClick={() => void write(value, true)} data-complaint-english>
            {t('complaintAi.toEnglish')}
          </Button>
        )
      )}
    </div>
  );
}
