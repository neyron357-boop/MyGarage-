import { useTranslation } from 'react-i18next';

/*
 * The tool's own words, Russian and English (the app's language picks them). Kept here, not in the app's dictionaries:
 * the tool is only in the test build and goes away whole, with its words (as devtools/feedback).
 */
const ru = {
  title: 'Диагностика iPhone',
  start: 'Начать запись',
  stop: 'Стоп',
  save: 'Сохранить JSON',
  remove: 'Удалить запись',
  state: 'Запись',
  idle: 'выключена',
  recording: (at: string) => `идёт с ${at}`,
  stopped: 'готова',
  interrupted: 'прервана: приложение закрылось',
  length: 'Длина',
  lengthOf: (sec: string, n: number) => `${sec} · событий: ${n}`,
  stopRow: 'Остановка',
  reason: { manual: 'вручную', timeLimit: 'сама: 10 минут', eventLimit: 'сама: 4000 событий', interrupted: '' } as Record<string, string>,
  mode: 'Открыто',
  modeApp: 'с экрана «Домой»',
  modeSafari: 'в Safari / браузере',
  modeUnknown: 'не определить',
  way: 'Сохранение',
  wayShare: 'меню «Поделиться»',
  wayDownload: 'скачивание файла',
  build: 'Сборка',
  what: 'Пишутся только время, размеры, положение и названия событий — без текста полей, номеров, телефонов, фото и адресов. Ничего не отправляется само.',
  limits: 'Не дольше 10 минут и 4000 событий.',
  replaceTitle: 'Начать новую запись?',
  replaceText: 'Прежняя запись будет удалена.',
  replace: 'Начать',
  started: 'Запись идёт — пройдите сценарий',
  stoppedToast: 'Запись остановлена',
  shared: 'Передано через «Поделиться»',
  cancelled: 'Не сохранено',
  downloaded: 'Файл скачан',
  removed: 'Запись удалена',
  undo: 'Отменить',
  unkept: 'Устройство не сохранило запись — сохраните JSON, пока приложение открыто',
};

const en: typeof ru = {
  title: 'iPhone diagnostics',
  start: 'Start recording',
  stop: 'Stop',
  save: 'Save JSON',
  remove: 'Delete recording',
  state: 'Recording',
  idle: 'off',
  recording: (at) => `on since ${at}`,
  stopped: 'ready',
  interrupted: 'interrupted: the app closed',
  length: 'Length',
  lengthOf: (sec, n) => `${sec} · events: ${n}`,
  stopRow: 'Stopped',
  reason: { manual: 'by hand', timeLimit: 'itself: 10 minutes', eventLimit: 'itself: 4000 events', interrupted: '' },
  mode: 'Opened',
  modeApp: 'from the Home Screen',
  modeSafari: 'in Safari / a browser',
  modeUnknown: 'cannot tell',
  way: 'Saving',
  wayShare: 'the Share sheet',
  wayDownload: 'a file download',
  build: 'Build',
  what: 'Only times, sizes, positions and event names are recorded — no text of fields, numbers, phones, photos or addresses. Nothing is sent by itself.',
  limits: 'Up to 10 minutes and 4000 events.',
  replaceTitle: 'Start a new recording?',
  replaceText: 'The previous recording will be deleted.',
  replace: 'Start',
  started: 'Recording — go through the scenario',
  stoppedToast: 'Recording stopped',
  shared: 'Handed over through Share',
  cancelled: 'Not saved',
  downloaded: 'File downloaded',
  removed: 'Recording deleted',
  undo: 'Undo',
  unkept: 'The device did not keep the recording — save the JSON while the app is open',
};

export type DiagStrings = typeof ru;

export function diagStrings(lang: string): DiagStrings {
  return lang.startsWith('en') ? en : ru;
}

export function useDiagStrings(): DiagStrings {
  const { i18n } = useTranslation();
  return diagStrings(i18n.language);
}
