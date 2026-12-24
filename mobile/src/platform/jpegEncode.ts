import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import type { JpegSize } from '../../../app/src/services/jpegEncode';
import { AppBlob } from './blob';
import { blobUrl, forgetUrl } from './files';

/*
 * In place of app/src/services/jpegEncode.ts (metro.config.js gives this one to the app's services): a photo made smaller and written as
 * JPEG by iOS itself, off the JavaScript thread. `openPicture` stands for `createImageBitmap`.
 */
export { fitSide, type JpegSize } from '../../../app/src/services/jpegEncode';

interface Picture {
  width: number;
  height: number;
  ref: ImageRef;
  close(): void;
}

export async function openPicture(file: unknown): Promise<Picture> {
  const url = blobUrl(file);
  try {
    const ref = await ImageManipulator.manipulate(url).renderAsync();
    return { width: ref.width, height: ref.height, ref, close: () => ref.release() };
  } finally {
    forgetUrl(url);
  }
}

export async function encodeJpegs(bmp: unknown, sizes: JpegSize[]): Promise<Blob[]> {
  const pic = bmp as Picture;
  try {
    const out: Blob[] = [];
    for (const { w, h, q } of sizes) {
      const made = await ImageManipulator.manipulate(pic.ref).resize({ width: w, height: h }).renderAsync();
      const saved = await made.saveAsync({ compress: q, format: SaveFormat.JPEG });
      made.release();
      const f = new File(saved.uri);
      out.push(new AppBlob([f.bytesSync()], { type: 'image/jpeg' }) as unknown as Blob);
      f.delete();
    }
    return out;
  } finally {
    pic.close();
  }
}
