/*
 * How a file leaves this server (v1.143.5, the audit Б-05): its type is the sender's word — a chat's «invoice.pdf» may say
 * `text/html`, and opened by its address it would run here. Pictures, films, sounds and PDFs go as they are; anything else goes as
 * a file to be saved, never shown.
 */
const SHOWN = /^(image\/(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff)|(audio|video)\/[\w.+-]+|application\/pdf)$/i;

/** The headers of a file of this type. */
export function fileHead(type) {
  const t = String(type || '');
  const plain = t.split(';')[0].trim();
  if (SHOWN.test(plain)) {
    // (a voice message's codec goes with it; nothing else: a browser takes the last type of a list for the file's)
    const codec = /;\s*(codecs="?[\w.+-]+"?)\s*$/i.exec(t)?.[1];
    return { 'Content-Type': codec ? `${plain}; ${codec}` : plain };
  }
  return {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': 'attachment',
    // (a file kept with no type of its own may still be a picture: the browser looks, as before)
    ...(plain && plain !== 'application/octet-stream' ? { 'X-Content-Type-Options': 'nosniff' } : {}),
  };
}
