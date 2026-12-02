import { Button, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconDeviceFloppy, IconPlayerRecordFilled, IconPlayerStopFilled, IconTrash } from '@tabler/icons-react';
import { useEffect, useReducer, useState } from 'react';
import { dubaiTime } from '../../domain/dates';
import { ConfirmModal, FormRow, RowGroup, undoToast } from '../../ui/components';
import { openedAsApp } from './env';
import { saveDiag, saveWay } from './exportFile';
import { deleteRecording, lastRecording, recState, restoreRecording, startRecording, stopRecording, subscribe } from './recorder';
import { useDiagStrings } from './strings';

/*
 * «Настройки → Диагностика iPhone» (the test build only): «Начать запись», «Стоп», «Сохранить JSON», «Удалить запись».
 * The recording runs while the app is used as always — nothing is drawn over it; this screen only says its state.
 */

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export default function DiagSection() {
  const w = useDiagStrings();
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribe(bump), []);
  const [replace, setReplace] = useState(false);
  const state = recState();
  const rec = state.recording ? null : lastRecording();
  const asApp = openedAsApp();
  const way = saveWay();
  const build = `${__APP_VERSION__}${__BUILD_COMMIT__ ? ` · ${__BUILD_COMMIT__}` : ''}`;
  const length = rec ? w.lengthOf(clock(rec.events[rec.events.length - 1]?.t ?? 0), rec.events.length) : null;
  const reason = rec?.state === 'stopped' && rec.stop ? w.reason[rec.stop.reason] : '';
  const status = state.recording ? w.recording(dubaiTime(state.startedAt)) : rec ? (rec.state === 'interrupted' ? w.interrupted : w.stopped) : w.idle;

  const start = () => {
    startRecording();
    notifications.show({ message: w.started, autoClose: 2500 });
  };
  const stop = () => {
    stopRecording('manual');
    notifications.show({ message: lastRecording() && !keptOk() ? w.unkept : w.stoppedToast, autoClose: 3000 });
  };
  const save = () => {
    if (!rec) return;
    // Made and handed over right in the tap: iOS opens the share sheet only then.
    void saveDiag(rec).then((how) => notifications.show({ message: how === 'shared' ? w.shared : how === 'cancelled' ? w.cancelled : w.downloaded, autoClose: 3000 }));
  };
  const remove = () => {
    const was = deleteRecording();
    if (was) undoToast(w.removed, w.undo, () => restoreRecording(was));
  };

  return (
    <Stack gap="md" data-diag-section>
      <RowGroup mt={0}>
        <FormRow label={w.state}>
          <span data-diag-status={state.recording ? 'recording' : rec ? rec.state : 'idle'}>{status}</span>
        </FormRow>
        {length && <FormRow label={w.length}>{length}</FormRow>}
        {reason && <FormRow label={w.stopRow}>{reason}</FormRow>}
        <FormRow label={w.mode}>{asApp === null ? w.modeUnknown : asApp ? w.modeApp : w.modeSafari}</FormRow>
        <FormRow label={w.way}>{way === 'share' ? w.wayShare : w.wayDownload}</FormRow>
        <FormRow label={w.build}>{build}</FormRow>
      </RowGroup>
      <Stack gap="sm">
        <Button size="lg" leftSection={<IconPlayerRecordFilled size={18} />} color="red" disabled={state.recording} onClick={() => (rec ? setReplace(true) : start())} data-diag="start">
          {w.start}
        </Button>
        <Button size="lg" color="dark" leftSection={<IconPlayerStopFilled size={18} />} disabled={!state.recording} onClick={stop} data-diag="stop">
          {w.stop}
        </Button>
        <Button size="lg" leftSection={<IconDeviceFloppy size={18} />} disabled={state.recording || !rec} onClick={save} data-diag="save">
          {w.save}
        </Button>
        <Button size="lg" variant="subtle" color="red" leftSection={<IconTrash size={18} />} disabled={state.recording || !rec} onClick={remove} data-diag="delete">
          {w.remove}
        </Button>
      </Stack>
      <Text size="xs" c="dimmed">
        {w.what} {w.limits}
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

/** Whether the stopped recording is on the device (not only in memory). */
function keptOk(): boolean {
  try {
    return !!localStorage.getItem('mygarage.diag.rec');
  } catch {
    return false;
  }
}
