/*
 * What kind a file from outside really may be (v1.143.5, the audit Б-05). A file of a WhatsApp chat comes with the type its sender
 * gave it: «invoice.pdf» of the type `text/html` opened as a page of the app itself — its code would read the app's key and base.
 * So a type is taken from a list, never as it came, and a PDF is told by its bytes.
 */

/** Types a browser only shows or plays — nothing in them runs. An SVG is not one: it may carry a script. */
const PICTURE = /^image\/(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff)$/;
const PLAYED = /^(audio|video)\/[\w.+-]+$/;
/** Documents handed over to another program (the phone's share sheet asks for the type). */
const HANDED = /^(application\/(pdf|msword|zip|rtf|vnd\.ms-(excel|word|powerpoint)|vnd\.openxmlformats-officedocument\.[\w.-]+|vnd\.oasis\.opendocument\.[\w-]+)|text\/(plain|csv|vcard|x-vcard))$/;

export const UNKNOWN_TYPE = 'application/octet-stream';

const plain = (mime: string | undefined) => (mime ?? '').split(';')[0].trim().toLowerCase();

/** «codecs=opus» of a type, and nothing else of what follows it: a browser takes the last type of a list for the file's. */
const codecOf = (mime: string) => /;\s*(codecs="?[\w.+-]+"?)\s*$/i.exec(mime)?.[1];

/** A picture that may be opened by its address (never an SVG). */
export const isPictureType = (mime: string | undefined): boolean =>
  // (not trimmed: a type filled up with spaces hides what comes after them)
  PICTURE.test((mime ?? '').split(';')[0].toLowerCase());

/** The type a file from outside is given here: as it came when it is on the list, else «just a file». */
export function safeType(mime: string | undefined): string {
  const m = plain(mime);
  // (a voice message's codec is part of what plays it)
  if (PLAYED.test(m)) return codecOf(mime!) ? `${m}; ${codecOf(mime!)}` : m;
  return PICTURE.test(m) || HANDED.test(m) ? m : UNKNOWN_TYPE;
}

/** A PDF by its bytes: «%PDF-» at its beginning (readers allow a little before it). */
export function looksPdf(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= end; i++) if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) return true;
  return false;
}
