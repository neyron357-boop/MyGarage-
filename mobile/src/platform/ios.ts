import { requireNativeModule } from 'expo';
import { Directory, File, FileMode, Paths, UploadType } from 'expo-file-system';
import { AppState } from 'react-native';
import type { Ios } from './handover';

/** modules/background-time: the time iOS gives an app put away. */
const time = requireNativeModule<{ left(): number; rest(): void }>('BackgroundTime');
export const rest = () => time.rest();

/** iOS sends from a file: a copy of its own, gone when it is sent — and those of the app's last run at its start (what they were is asked of the server). */
const dir = new Directory(Paths.cache, 'to-server');
if (dir.exists) dir.delete();
let next = 1;
const PIECE = 1024 * 1024;

export const hidden = () => AppState.currentState === 'background';

export const ios: Ios = {
  hidden,
  left: () => time.left(),
  onFront(fn) {
    const ear = AppState.addEventListener('change', () => hidden() || fn());
    return () => ear.remove();
  },
  upload(bytes, url, headers, moved) {
    const ctl = new AbortController();
    const done = (async () => {
      dir.create({ intermediates: true, idempotent: true });
      // (a name of this run's own: iOS may still hold one of the last)
      const file = new File(dir, `${Date.now()}-${next++}`);
      try {
        file.create();
        const to = file.open(FileMode.WriteOnly);
        try {
          for (let at = 0; at < bytes.size; at += PIECE) await to.writeBytes(bytes._read(at, Math.min(at + PIECE, bytes.size)));
        } finally {
          to.close();
        }
        const { status, body } = await file.upload(url, { httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, headers, sessionType: 'background', onProgress: moved, signal: ctl.signal });
        return { status, body };
      } finally {
        if (file.exists) file.delete();
      }
    })();
    return { done, cancel: () => ctl.abort() };
  },
};
