import { Directory, File, Paths } from 'expo-file-system';
import { AppBlob } from './blob';

/*
 * `URL.createObjectURL`: iOS shows a picture and plays a video from a file, so a Blob is written into the cache under a name of its own.
 * The folder is emptied at every start — an address lives no longer than the app, as on a page.
 */
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'application/pdf': 'pdf' };
const dir = new Directory(Paths.cache, 'blobs');
let next = 1;

export function emptyBlobFiles() {
  if (dir.exists) dir.delete();
  dir.create({ intermediates: true });
}

export function blobUrl(b: unknown): string {
  if (!(b instanceof AppBlob)) throw new TypeError('createObjectURL: not a Blob');
  const f = new File(dir, `${next++}.${EXT[b.type.split(';')[0]] ?? 'bin'}`);
  f.create({ overwrite: true });
  f.write(b.bytesNow());
  return f.uri;
}

export function forgetUrl(url: string) {
  if (!url.startsWith(dir.uri)) return;
  const f = new File(url);
  if (f.exists) f.delete();
}
