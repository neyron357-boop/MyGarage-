import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Panel } from './panel';
import { PickLayer } from './pick';
import { fbDb, toSend } from './store';
import { useFbStrings } from './strings';

/** What the pencil opens (loaded on its first use): pick mode, or «Мои замечания». */
export default function FeedbackUI({ mode, onMode, onToast }: { mode: 'pick' | 'panel'; onMode: (m: 'pick' | 'panel' | null) => void; onToast: (t: string) => void }) {
  const s = useFbStrings();
  const newCount = useLiveQuery(() => fbDb().notes.where('status').equals('new').count(), []) ?? 0;
  const askCount = useLiveQuery(() => fbDb().notes.where('status').equals('new').filter(toSend).count(), []) ?? 0;
  // «Отправить · N» in «Варианты»: the list opens with those places chosen and their ZIP already being made.
  const [send, setSend] = useState(false);
  if (mode === 'pick')
    return (
      <PickLayer
        s={s}
        newCount={newCount}
        askCount={askCount}
        onAsked={(n) => onToast(s.asked(n))}
        onSend={() => (setSend(true), onMode('panel'))}
        onExit={() => onMode(null)}
        onPanel={() => onMode('panel')}
        onSaved={(n) => {
          onToast(s.saved(n));
          onMode(null);
        }}
      />
    );
  return <Panel s={s} onClose={() => onMode(null)} send={send} onPick={() => (setSend(false), onMode('pick'))} onToast={onToast} />;
}
