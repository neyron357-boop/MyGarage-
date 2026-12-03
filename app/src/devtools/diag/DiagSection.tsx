import { Button, Stack, Switch, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconDeviceFloppy, IconPlayerRecordFilled, IconPlayerStopFilled, IconShare2, IconTrash } from '@tabler/icons-react';
import { useEffect, useReducer, useState } from 'react';
import { dubaiTime, formatDateTime } from '../../domain/dates';
import { ConfirmModal, FormRow, RowGroup, undoToast } from '../../ui/components';
import { openedAsApp } from './env';
import { saveDiag, saveWay } from './exportFile';
import { askMotion } from './marks';
import { deleteRecording, loadRecordings, recordings, recState, restoreRecording, startRecording, stopRecording, subscribe, type ShakeState } from './recorder';
import { ISSUE_KINDS, KEEP_FILES, type KeptRec, type Signal } from './schema';
import { useDiagStrings, type DiagStrings } from './strings';
import { wordsOfKey } from './uiKeys';

/*
 * «Настройки → Диагностика iPhone»: «Начать запись», «Стоп», «Отправить файл», «Удалить запись». The recording runs while
 * the app is used as always — nothing is drawn over it; this screen only says its state and, after «Стоп», what the
 * recording noticed (insights.ts), the person's own marks and a short summary. v1.42 («Смена»): a whole day, going on
 * over the app's restarts; the file is made after «Стоп» off the page (a ZIP); the last KEEP_FILES are kept.
 */

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0');
  return `${h ? `${h}:` : ''}${mm}:${String(s % 60).padStart(2, '0')}`;
};

const SHAKE_KEY = 'mygarage.diag.shake';
const shakeWanted = () => {
  try {
    return localStorage.getItem(SHAKE_KEY) !== '0';
  } catch {
    return true;
  }
};

export default function DiagSection() {
  const w = useDiagStrings();
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribe(bump), []);
  useEffect(() => {
    void loadRecordings().then(bump);
  }, []);
  const [replace, setReplace] = useState(false);
  const [shake, setShake] = useState(shakeWanted);
  const [shakeState, setShakeState] = useState<ShakeState | null>(null);
  const state = recState();
  const { list, unkept } = recordings();
  const rec = state.recording || state.building ? null : (list[0] ?? null);
  const earlier = state.recording ? list : list.slice(rec ? 1 : 0);
  const asApp = openedAsApp();
  const way = saveWay();
  const build = `${__APP_VERSION__}${__BUILD_COMMIT__ ? ` · ${__BUILD_COMMIT__}` : ''}`;
  const length = rec ? w.lengthOf(w.span(rec.ms), rec.n) : null;
  const reason = rec?.state === 'stopped' && rec.stop ? w.reason[rec.stop.reason] : '';
  const status = state.recording
    ? `${w.recording(dubaiTime(state.startedAt))}${state.seg > 0 ? ` · ${w.resumed(state.seg)}` : ''}`
    : state.building
      ? w.building
      : rec
        ? rec.state === 'interrupted'
          ? w.interrupted
          : w.stopped
        : w.idle;
  const statusKey = state.recording ? 'recording' : state.building ? 'building' : rec ? rec.state : 'idle';

  const start = () => {
    // The motion sensor is asked right in the tap (iOS lets a page ask only then); the recording starts once it answered.
    const begin = (s: ShakeState) => {
      setShakeState(s);
      startRecording({ shake: s });
      notifications.show({ message: w.started, autoClose: 2500 });
    };
    if (shake) void askMotion().then(begin);
    else begin('off');
  };
  const stop = () => {
    stopRecording('manual');
    notifications.show({ message: w.stoppedToast, autoClose: 3000 });
  };
  const save = (x: KeptRec | null) => {
    if (!x) return;
    // Handed over right in the tap (the file was made at «Стоп»): iOS opens the share sheet only then.
    void saveDiag(x).then((how) => {
      if (how !== 'none') notifications.show({ message: how === 'shared' ? w.shared : how === 'cancelled' ? w.cancelled : w.downloaded, autoClose: 3000 });
    });
  };
  const remove = (x: KeptRec | null) => {
    if (!x) return;
    deleteRecording(x);
    undoToast(w.removed, w.undo, () => restoreRecording(x));
  };
  const toggleShake = (on: boolean) => {
    setShake(on);
    try {
      localStorage.setItem(SHAKE_KEY, on ? '1' : '0');
    } catch {
      // the switch still works for this time
    }
  };
  const busy = state.recording || state.building;

  return (
    <Stack gap="md" data-diag-section>
      <RowGroup mt={0}>
        <FormRow label={w.state}>
          <span data-diag-status={statusKey} data-diag-seg={state.recording ? state.seg : undefined}>
            {status}
          </span>
        </FormRow>
        {state.recording && <FormRow label={w.length}>{w.lengthOf(w.span(Date.now() - Date.parse(state.startedAt)), state.events)}</FormRow>}
        {length && <FormRow label={w.length}>{length}</FormRow>}
        {rec && rec.size > 0 && (
          <FormRow label={w.size}>
            <span data-diag-size={rec.size}>{w.sizeOf(rec.size)}</span>
          </FormRow>
        )}
        {reason && <FormRow label={w.stopRow}>{reason}</FormRow>}
        <FormRow label={w.mode}>{asApp === null ? w.modeUnknown : asApp ? w.modeApp : w.modeSafari}</FormRow>
        <FormRow label={w.way}>{way === 'share' ? w.wayShare : w.wayDownload}</FormRow>
        <FormRow label={w.build}>{build}</FormRow>
        <FormRow label={w.shake}>
          {state.recording && shakeState === 'denied' ? (
            <span data-diag-shake="denied">{w.shakeDenied}</span>
          ) : (
            <Switch checked={shake} onChange={(e) => toggleShake(e.currentTarget.checked)} disabled={busy} aria-label={w.shake} data-diag-shake={shake ? 'on' : 'off'} />
          )}
        </FormRow>
      </RowGroup>
      <Stack gap="sm">
        <Button size="lg" leftSection={<IconPlayerRecordFilled size={18} />} color="red" disabled={busy} onClick={() => (list.length >= KEEP_FILES ? setReplace(true) : start())} data-diag="start">
          {w.start}
        </Button>
        <Button size="lg" color="dark" leftSection={<IconPlayerStopFilled size={18} />} disabled={!state.recording} onClick={stop} data-diag="stop">
          {w.stop}
        </Button>
        <Button size="lg" leftSection={<IconDeviceFloppy size={18} />} disabled={busy || !rec} onClick={() => save(rec)} data-diag="save">
          {w.save}
        </Button>
        <Button size="lg" variant="subtle" color="red" leftSection={<IconTrash size={18} />} disabled={busy || !rec} onClick={() => remove(rec)} data-diag="delete">
          {w.remove}
        </Button>
      </Stack>
      {unkept && (
        <Text size="sm" c="red" data-diag-unkept>
          {w.unkept}
        </Text>
      )}
      <Text size="sm" data-diag-markhow>
        {w.markHow}
        {shake ? w.markHowShake : ''}.
      </Text>
      {rec?.insights && <Findings w={w} rec={rec} />}
      {earlier.length > 0 && (
        <RowGroup title={w.earlier} mt={0} data-diag-earlier>
          {earlier.map((x) => (
            <FormRow key={x.id} label={w.earlierOf(formatDateTime(x.id), w.span(x.ms))}>
              <Button size="compact-sm" variant="subtle" leftSection={<IconShare2 size={16} />} onClick={() => save(x)} data-diag="save-earlier">
                {x.size > 0 ? w.sizeOf(x.size) : w.save}
              </Button>
            </FormRow>
          ))}
        </RowGroup>
      )}
      <Text size="xs" c="dimmed">
        {w.shift} {w.what} {w.limits}
      </Text>
      <ConfirmModal
        opened={replace}
        onClose={() => setReplace(false)}
        title={w.replaceTitle}
        confirmLabel={w.replace}
        color="red"
        onConfirm={async () => {
          start();
          return true;
        }}
      >
        <Text size="sm">{w.replaceText}</Text>
      </ConfirmModal>
    </Stack>
  );
}

/** Where a moment was: the screen and the sheet on it, in the person's words. */
function place(w: DiagStrings, x: Signal): string {
  const screen = x.screen ? (w.screen[x.screen] ?? w.screen.other) : '';
  const sheet = x.sheet ? (w.sheet[x.sheet] ?? w.sheet.sheet) : '';
  return [screen, sheet].filter(Boolean).join(' · ');
}

function Findings({ w, rec }: { w: DiagStrings; rec: KeptRec }) {
  const ins = rec.insights!;
  const issues = new Set<string>(ISSUE_KINDS);
  const kinds = ins.top.filter((k) => k !== 'mark');
  const looks = kinds.reduce((n, k) => n + (issues.has(k) ? (ins.count[k] ?? 0) : 0), 0);
  const marks = ins.signals.filter((x) => x.kind === 'mark');
  const worstOf = (k: string) => Math.max(...ins.signals.filter((x) => x.kind === k).map((x) => x.sev));
  // The button it was most often (v1.41.1): the app's own words for its key — never anything typed or shown from the data.
  const buttonOf = (k: string) => {
    const n = new Map<string, number>();
    for (const x of ins.signals) if (x.kind === k && x.key) n.set(x.key, (n.get(x.key) ?? 0) + 1);
    const top = [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
    const words = top ? wordsOfKey(top) : null;
    return words ? ` · «${words}»` : '';
  };
  const ms = (n: number | null) => (n === null ? '—' : w.ms(n));
  return (
    <Stack gap={0} data-diag-findings>
      {marks.length > 0 && (
        <RowGroup title={w.marks} mt={0}>
          {marks.map((m) => (
            <FormRow key={m.t} label={`${clock(m.t)} · ${place(w, m) || w.screen.other}`} align="left">
              <Text size="sm" c="dimmed" data-diag-mark>
                {m.before?.length ? `${w.before}: ${m.before.slice(0, 2).map((k) => w.signal[k] ?? k).join(', ')}` : ''}
              </Text>
            </FormRow>
          ))}
        </RowGroup>
      )}
      <RowGroup title={w.found}>
        {kinds.length === 0 ? (
          <FormRow label={w.nothing} />
        ) : (
          kinds.map((k) => (
            <FormRow key={k} label={`${w.signal[k] ?? k}${buttonOf(k)}`}>
              <span data-diag-signal={k} data-sev={worstOf(k)} style={{ color: worstOf(k) >= 3 ? 'var(--mantine-color-red-6)' : worstOf(k) === 2 ? 'var(--mantine-color-orange-6)' : undefined }}>
                {ins.count[k]}
              </span>
            </FormRow>
          ))
        )}
      </RowGroup>
      <RowGroup title={w.summary}>
        <FormRow label={w.taps}>{w.tapsOf(ins.taps.n, ins.taps.small)}</FormRow>
        {ins.response.n > 0 && <FormRow label={w.response}>{w.responseOf(ms(ins.response.paintMid ?? ins.response.firstMid), ms(ins.response.paintMax))}</FormRow>}
        {ins.frames.smooth !== null && <FormRow label={w.smooth}>{w.smoothOf(w.pct(ins.frames.smooth), ms(ins.frames.worst))}</FormRow>}
        {ins.keyboard.opens > 0 && <FormRow label={w.keyboard}>{w.keyboardOf(ins.keyboard.opens, ms(ins.keyboard.upMid))}</FormRow>}
        {ins.typing.inputs > 0 && <FormRow label={w.typing}>{w.typingOf(ins.typing.inputs, ins.typing.deletes)}</FormRow>}
        {ins.saves.n > 0 && <FormRow label={w.saves}>{w.savesOf(ms(ins.saves.mid), ms(ins.saves.max))}</FormRow>}
        {ins.launches && ins.launches.n > 0 && <FormRow label={w.launches}>{w.launchesOf(ins.launches.n, ms(ins.launches.mid))}</FormRow>}
        {ins.stalls && ins.stalls.n > 0 && <FormRow label={w.stalls}>{w.stallsOf(ins.stalls.n, ms(ins.stalls.max))}</FormRow>}
        {ins.design && <FormRow label={w.look}>{w.lookOf(looks)}</FormRow>}
      </RowGroup>
    </Stack>
  );
}
