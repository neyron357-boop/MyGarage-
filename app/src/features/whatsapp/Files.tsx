import { Button, Modal, Text, Textarea } from '@mantine/core';
import { IconCrop, IconFile, IconFileText, IconPencil, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { fileSize, MAX_FILE_BYTES } from '../../domain/whatsapp';
import { useHistoryLayer, useLockScroll } from '../../ui/historyLayer';
import { PhotoDraw } from '../../ui/PhotoDraw';
import { SendPlane } from './icons';

/* ---------- Files about to be sent ---------- */

export interface Picked {
  file: File;
  url?: string;
}
/** Files picked and not sent (v0.84, «возврат сохраняет выбранный файл и подпись в черновике текущего чата»), by chat. */
export const pickedDrafts = new Map<string, { files: Picked[]; caption: string }>();

interface FilesProps {
  files: Picked[];
  to: string;
  job?: string;
  opened: boolean;
  caption: string;
  onCaption: (s: string) => void;
  onClose: () => void;
  onSend: () => void;
  onDrop: () => void;
  desk?: boolean;
  onMore?: () => void;
  onRemove?: (i: number) => void;
  onReplace?: (i: number, file: File) => void;
  /** v1.93: files pasted (Ctrl+V) while this is open — added to those already here, the newest shown. */
  onAdd?: (files: File[]) => void;
}

/**
 * A paste while the picked files are open (v1.93, the owner: «последовательная вставка через Ctrl+V при открытом окне
 * предпросмотра добавляет каждое фото к ранее вставленным»): the pasted files join them — anywhere in the window, the caption's
 * field too (its words are pasted as ever: only files are taken).
 */
export function usePasteFiles(opened: boolean, onAdd?: (files: File[]) => void) {
  const add = useRef(onAdd);
  add.current = onAdd;
  useEffect(() => {
    if (!opened) return;
    const on = (e: ClipboardEvent) => {
      const list = [...(e.clipboardData?.files ?? [])];
      if (!list.length || !add.current) return;
      e.preventDefault();
      e.stopPropagation();
      add.current(list);
    };
    window.addEventListener('paste', on, true);
    return () => window.removeEventListener('paste', on, true);
  }, [opened]);
}
const isPhoto = (f: Picked) => !!f.url && !f.file.type.startsWith('video/');
const sizeOf = (f: Picked, t: (k: string) => string) => {
  const s = fileSize(f.file.size);
  return s ? `${s.n} ${t(`wa.unit.${s.unit}`)}` : '';
};
/** The small picture of a picked file in the strip. */
function Tile({ f }: { f: Picked }) {
  if (isPhoto(f)) return <img src={f.url} alt="" />;
  if (f.url) return <video src={`${f.url}#t=0.1`} muted playsInline preload="metadata" />;
  return <IconFile size={22} stroke={1.6} aria-hidden />;
}

/**
 * What was picked, before it goes (v0.84): the pictures as they are, a document by its name and size — to whom, on which
 * job, a caption — and one button. Closed without sending: kept with the chat («📎 N» over the field opens it again).
 */
export function FilesSheet({ files, to, job, opened, caption, onCaption, onClose, onSend, onDrop, desk, onMore, onRemove, onReplace, onAdd }: FilesProps) {
  const { t } = useTranslation();
  const tooBig = files.some((f) => f.file.size > MAX_FILE_BYTES);
  const [at, setAt] = useState(Math.max(0, files.length - 1));
  usePasteFiles(opened, onAdd);
  // One more picked or pasted — it is the one shown.
  const n = files.length;
  const was = useRef(n);
  useLayoutEffect(() => {
    if (n > was.current) setAt(n - 1);
    was.current = n;
  }, [n]);
  const cur = files[Math.min(at, files.length - 1)];
  const [editing, setEditing] = useState<{ i: number; file: File; start: 'crop' | 'draw' } | null>(null);
  const editLoad = useCallback(() => Promise.resolve<Blob | undefined>(editing?.file), [editing]);
  if (desk)
    // A PC (v1.58.2, the WhatsApp audit В5): over the chat, large — the picked one big, all of them in a strip under it,
    // «＋» for more, the caption, one button.
    // v1.66.2 (feedback #48, «добавить тут обрезки и возможность рисовать марки и метки и тд»): a photo — «Обрезать» and
    // «Нарисовать» above it (ui/PhotoDraw: cut and turned; a pen, an arrow, a circle, a box, words); «Готово» there — the changed
    // copy takes the picked one's place here, nothing goes until «Отправить».
    return (
      <>
        <Modal opened={opened} onClose={onClose} title={t('wa.toWho', { name: to })} size="min(1040px, 92vw)" classNames={{ content: 'wa-files-big' }}>
          <div className="wa-files-stage" data-wa-files>
            {job && <Text size="sm" c="dimmed">{job}</Text>}
            {cur && isPhoto(cur) && onReplace && (
              <div className="wa-files-tools">
                <Button radius="xl" size="sm" variant="default" leftSection={<IconCrop size={17} stroke={2} />} onClick={() => setEditing({ i: files.indexOf(cur), file: cur.file, start: 'crop' })} data-wa-files-crop>
                  {t('draw.crop')}
                </Button>
                <Button radius="xl" size="sm" variant="default" leftSection={<IconPencil size={17} stroke={2} />} onClick={() => setEditing({ i: files.indexOf(cur), file: cur.file, start: 'draw' })} data-wa-files-draw>
                  {t('photos.draw')}
                </Button>
              </div>
            )}
            <div className="wa-files-view">
              {cur && isPhoto(cur) ? (
                <img src={cur.url} alt="" />
              ) : cur?.url ? (
                <video key={cur.url} src={cur.url} controls playsInline preload="metadata" />
              ) : cur ? (
                <span className="wa-files-doc">
                  <IconFile size={56} stroke={1.4} aria-hidden />
                  <span className="wa-doc-name">{cur.file.name}</span>
                  <span className="wa-doc-meta">{sizeOf(cur, t)}</span>
                </span>
              ) : null}
            </div>
            <div className="wa-files-strip" role="listbox" aria-label={t('wa.addFile.title')}>
              {files.map((f, i) => (
                <span key={i} className="wa-files-tile" data-on={i === Math.min(at, files.length - 1) || undefined} data-big={f.file.size > MAX_FILE_BYTES || undefined}>
                  <button type="button" className="wa-files-pick" onClick={() => setAt(i)} aria-label={f.file.name}>
                    <Tile f={f} />
                  </button>
                  {onRemove && files.length > 1 && (
                    <button type="button" className="wa-files-x" aria-label={t('common.delete')} onClick={() => { onRemove(i); setAt((x) => Math.max(0, Math.min(x, files.length - 2))); }}>
                      <IconX size={12} stroke={2.6} />
                    </button>
                  )}
                </span>
              ))}
              {onMore && (
                <button type="button" className="wa-files-more" aria-label={t('wa.moreFiles')} onClick={onMore} data-wa-files-more>
                  <IconPlus size={22} stroke={1.8} />
                </button>
              )}
            </div>
            {tooBig && (
              <Text size="sm" c="red.6">
                {t('wa.err.tooBig')}
              </Text>
            )}
            <div className="wa-files-foot">
              <Textarea
                className="wa-files-caption"
                value={caption}
                onChange={(e) => onCaption(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !tooBig) {
                    e.preventDefault();
                    onSend();
                  }
                }}
                placeholder={t('wa.caption')}
                aria-label={t('wa.caption')}
                autosize
                minRows={1}
                maxRows={4}
                data-autofocus
                autoFocus
              />
              <Button variant="subtle" color="red" onClick={onDrop} data-wa-files-drop>
                {t('wa.dropFiles')}
              </Button>
              <Button color="green" disabled={tooBig} leftSection={<SendPlane size={18} />} onClick={onSend} data-wa-files-send>
                {t('wa.sendN', { count: files.length })}
              </Button>
            </div>
          </div>
        </Modal>
        {editing && onReplace && (
          <PhotoDraw
            load={editLoad}
            title={to}
            name={editing.file.name}
            start={editing.start}
            onClose={() => setEditing(null)}
            onDone={(file) => {
              // (The picked file still where it was: a strip changed meanwhile — by its own file, not its old place.)
              const i = files[editing.i]?.file === editing.file ? editing.i : files.findIndex((f) => f.file === editing.file);
              if (i >= 0) onReplace(i, file);
            }}
          />
        )}
      </>
    );
  return opened ? <FilesFull files={files} to={to} job={job} caption={caption} onCaption={onCaption} onClose={onClose} onSend={onSend} onDrop={onDrop} onMore={onMore} onRemove={onRemove} onReplace={onReplace} /> : null;
}

/**
 * The same on a phone (v1.83): the whole screen, as WhatsApp's own step before a photo goes — the picked one large on black (a swipe to
 * the side — the next), «Обрезать» and «Нарисовать» over it, all of them in a strip with «＋», the caption and the round «Отправить»
 * under the thumb. Back and × keep them with the chat («📎 N»), the bin throws the one shown away.
 */
function FilesFull({ files, to, job, caption, onCaption, onClose, onSend, onDrop, onMore, onRemove, onReplace }: Omit<FilesProps, 'opened' | 'desk'>) {
  const { t } = useTranslation();
  const release = useHistoryLayer('mgWaFiles', onClose);
  useLockScroll();
  const close = useCallback(() => {
    release();
    onClose();
  }, [release, onClose]);
  const [at, setAt] = useState(Math.max(0, files.length - 1));
  const i = Math.min(at, files.length - 1);
  const cur = files[i];
  const pager = useRef<HTMLDivElement>(null);
  const tooBig = files.some((f) => f.file.size > MAX_FILE_BYTES);
  const [editing, setEditing] = useState<{ file: File; start: 'crop' | 'draw' } | null>(null);
  const editLoad = useCallback(() => Promise.resolve<Blob | undefined>(editing?.file), [editing]);
  const go = (k: number, smooth = true) => {
    setAt(k);
    const el = pager.current;
    el?.scrollTo({ left: k * el.clientWidth, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  };
  // Opened at the last one picked; one more picked — shown.
  const n = files.length;
  useLayoutEffect(() => {
    go(n - 1, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  return createPortal(
    <div className="wa-send" role="dialog" aria-modal="true" aria-label={t('wa.toWho', { name: to })} data-wa-files>
      <div className="wa-send-top">
        <button type="button" className="cam-icon" onClick={close} aria-label={t('common.close')} data-wa-files-x>
          <IconX size={22} stroke={2} />
        </button>
        <div className="wa-send-tools">
          {cur && isPhoto(cur) && onReplace && (
            <>
              <button type="button" className="cam-icon" onClick={() => setEditing({ file: cur.file, start: 'crop' })} aria-label={t('draw.crop')} data-wa-files-crop>
                <IconCrop size={21} stroke={1.9} />
              </button>
              <button type="button" className="cam-icon" onClick={() => setEditing({ file: cur.file, start: 'draw' })} aria-label={t('photos.draw')} data-wa-files-draw>
                <IconPencil size={21} stroke={1.9} />
              </button>
            </>
          )}
          <button
            type="button"
            className="cam-icon"
            aria-label={t(files.length > 1 ? 'common.delete' : 'wa.dropFiles')}
            onClick={() => {
              if (files.length > 1 && onRemove) return onRemove(i);
              release();
              onDrop();
            }}
            data-wa-files-drop
          >
            <IconTrash size={21} stroke={1.9} />
          </button>
        </div>
      </div>
      <div
        className="wa-send-pager"
        ref={pager}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientWidth) setAt(Math.max(0, Math.min(files.length - 1, Math.round(el.scrollLeft / el.clientWidth))));
        }}
      >
        {files.map((f, k) => (
          <div key={f.url ?? `${f.file.name}-${k}`} className="wa-send-page">
            {isPhoto(f) ? (
              <img src={f.url} alt="" draggable={false} />
            ) : f.url ? (
              <video src={`${f.url}#t=0.1`} controls playsInline preload="metadata" />
            ) : (
              <span className="wa-send-doc" data-big={f.file.size > MAX_FILE_BYTES || undefined}>
                <IconFileText size={64} stroke={1.2} aria-hidden />
                <span className="wa-doc-name">{f.file.name}</span>
                <span className="wa-doc-meta">{sizeOf(f, t)}</span>
              </span>
            )}
          </div>
        ))}
      </div>
      <div className="wa-send-foot">
        {tooBig && (
          <span className="wa-send-big" role="alert">
            {t('wa.err.tooBig')}
          </span>
        )}
        {(files.length > 1 || onMore) && (
          <div className="wa-send-strip" role="listbox" aria-label={t('wa.addFile.title')}>
            {files.length > 1 &&
              files.map((f, k) => (
                <button key={f.url ?? `${f.file.name}-${k}`} type="button" role="option" aria-selected={k === i} className="wa-send-tile" data-on={k === i || undefined} data-big={f.file.size > MAX_FILE_BYTES || undefined} onClick={() => go(k)} aria-label={f.file.name}>
                  <Tile f={f} />
                </button>
              ))}
            {onMore && (
              <button type="button" className="wa-send-tile" data-more aria-label={t('wa.moreFiles')} onClick={onMore} data-wa-files-more>
                <IconPlus size={22} stroke={1.8} />
              </button>
            )}
          </div>
        )}
        <div className="wa-send-row">
          <Textarea className="wa-send-caption" value={caption} onChange={(e) => onCaption(e.currentTarget.value)} placeholder={t('wa.caption')} aria-label={t('wa.caption')} autosize minRows={1} maxRows={4} />
          <button
            type="button"
            className="wa-send-btn tap"
            disabled={tooBig}
            aria-label={t('wa.sendN', { count: files.length })}
            onClick={() => {
              release();
              onSend();
            }}
            data-wa-files-send
          >
            <SendPlane size={22} />
            {files.length > 1 && <span className="wa-send-n tnum">{files.length}</span>}
          </button>
        </div>
        <span className="wa-send-to">{[to, job].filter(Boolean).join(' · ')}</span>
      </div>
      {editing && onReplace && (
        <PhotoDraw
          load={editLoad}
          title={to}
          name={editing.file.name}
          start={editing.start}
          onClose={() => setEditing(null)}
          onDone={(file) => {
            const k = files.findIndex((f) => f.file === editing.file);
            if (k >= 0) onReplace(k, file);
          }}
        />
      )}
    </div>,
    document.body,
  );
}
