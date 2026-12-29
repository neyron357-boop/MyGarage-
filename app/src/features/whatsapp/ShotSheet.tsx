import { Button, Loader, Modal } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArrowForwardUp, IconChevronDown, IconChevronUp, IconCopy, IconDownload, IconPhoto, IconRefresh, IconShare2 } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { takeWaShot, type WaShot } from '../../services/waShot';
import { sendWaFile } from '../../services/whatsapp';
import { copyImage } from '../../ui/clipboard';
import { haptic } from '../../ui/haptics';
import { useErrorText, usePhone } from '../../ui/hooks';
import { downloadFile, shareOrDownload } from '../../ui/share';
import { ChatPicker } from './ChatPicker';

/** Most of a phone's screen: a few lines of the last picture stay on the next one. */
const STEP = 520;

/**
 * «Скриншот» (v1.131, №153): the chat as WhatsApp Web itself shows it, a phone's size, taken as the sheet opens; ⌃ ⌄ — another part of the
 * chat. Then one thing with it: forwarded to a chat (or shared, copied, saved) — or, asked for a yes (`use`), kept as that yes. Not kept
 * anywhere by itself: closed — it is gone.
 */
export function ShotSheet({ opened, onClose, chat, at, title, use, onGallery }: {
  opened: boolean;
  onClose: () => void;
  /** The chat — or how it is found (a customer's number is asked about once). */
  chat: string | (() => Promise<string | null>);
  /** At this message; none — the chat's end. */
  at?: string;
  title: string;
  use?: { label: string; run: (file: File) => void };
  /** His yes is on another screenshot: from the gallery, as before. */
  onGallery?: () => void;
}) {
  const { t } = useTranslation();
  const phone = usePhone();
  const errorText = useErrorText();
  const [shot, setShot] = useState<(WaShot & { url: string }) | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState('');
  const [picking, setPicking] = useState(false);
  const id = useRef<string>();
  const run = useRef(0);
  const find = useRef(chat);
  const say = useRef(errorText);
  say.current = errorText;

  const take = useCallback(
    async (by: number) => {
      const mine = ++run.current;
      setBusy(true);
      setFailed('');
      try {
        id.current ??= (typeof find.current === 'string' ? find.current : await find.current()) ?? '';
        const next = id.current ? await takeWaShot(id.current, { id: at, by }) : null;
        if (mine !== run.current) return;
        if (next) setShot({ ...next, url: URL.createObjectURL(next.file) });
        else {
          id.current = undefined;
          setFailed(t('wa.shot.noChat'));
        }
      } catch (e) {
        if (mine === run.current) setFailed(say.current(e));
      } finally {
        if (mine === run.current) setBusy(false);
      }
    },
    [at, t],
  );
  useEffect(() => {
    void take(0);
    return () => void run.current++;
  }, [take]);
  const url = shot?.url;
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const go = (dir: 1 | -1) => {
    haptic('selection');
    void take((shot?.by ?? 0) + dir * STEP);
  };
  const ready = !!shot && !busy;
  return (
    <>
      <Modal opened={opened} onClose={onClose} title={title} size={phone ? undefined : 460}>
        <div className="wa-shot" data-wa-shot={busy ? 'busy' : failed ? 'failed' : 'ready'}>
          <div className="wa-shot-stage">
            <div className="wa-shot-frame" data-dim={(busy && !!shot) || undefined}>
              {shot && <img src={shot.url} alt={title} draggable={false} data-wa-shot-img />}
              {busy && (
                <span className="wa-shot-over">
                  <Loader size="sm" />
                </span>
              )}
              {failed && !busy && (
                <span className="wa-shot-over" role="alert">
                  <span className="wa-shot-said">{failed}</span>
                  <Button size="compact-md" radius="xl" variant="default" leftSection={<IconRefresh size={16} />} onClick={() => void take(shot?.by ?? 0)} data-wa-shot-again>
                    {t('wa.gate.retry')}
                  </Button>
                </span>
              )}
            </div>
            <div className="wa-shot-steps">
              <button type="button" className="wa-shot-step tap" aria-label={t('wa.shot.up')} disabled={!ready || !shot.up} onClick={() => go(-1)} data-wa-shot-up>
                <IconChevronUp size={24} stroke={2} />
              </button>
              <button type="button" className="wa-shot-step tap" aria-label={t('wa.shot.down')} disabled={!ready || !shot.down} onClick={() => go(1)} data-wa-shot-down>
                <IconChevronDown size={24} stroke={2} />
              </button>
            </div>
          </div>
          <div className="sheet-footer wa-shot-foot">
            {use ? (
              <>
                <Button size="lg" fullWidth disabled={!ready} onClick={() => shot && (use.run(shot.file), onClose())} data-wa-shot-use>
                  {use.label}
                </Button>
                {onGallery && (
                  // (inside the tap: the phone opens the gallery only then)
                  <Button variant="subtle" color="gray" fullWidth leftSection={<IconPhoto size={18} />} onClick={() => (onGallery(), onClose())} data-wa-shot-gallery>
                    {t('wa.shot.gallery')}
                  </Button>
                )}
              </>
            ) : (
              <>
                <Button size="lg" fullWidth disabled={!ready} leftSection={<IconArrowForwardUp size={20} />} onClick={() => setPicking(true)} data-wa-shot-forward>
                  {t('wa.forward')}
                </Button>
                <div className="wa-shot-more">
                  {!phone && (
                    <Button
                      variant="default"
                      disabled={!ready}
                      leftSection={<IconCopy size={18} />}
                      onClick={() => shot && void copyImage(shot.file).then((ok) => notifications.show(ok ? { color: 'green', message: t('common.copied') } : { color: 'orange', message: t('wa.shot.noCopy') }))}
                      data-wa-shot-copy
                    >
                      {t('wa.copy')}
                    </Button>
                  )}
                  <Button variant="default" disabled={!ready} leftSection={phone ? <IconShare2 size={18} /> : <IconDownload size={18} />} onClick={() => shot && (phone ? shareOrDownload(shot.file) : downloadFile(shot.file))} data-wa-shot-share>
                    {t(phone ? 'wa.share' : 'wa.save')}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </Modal>
      {!use && (
        <ChatPicker
          opened={picking}
          onClose={() => setPicking(false)}
          kind="person"
          title={t('wa.forwardTo')}
          confirmLabel={t('wa.forward')}
          onPick={(to) => {
            if (!shot) return;
            onClose();
            void sendWaFile(to.chat, shot.file, { name: shot.file.name })
              .then(() => {
                haptic('success');
                notifications.show({ color: 'green', message: t('wa.forwarded2', { name: to.name }) });
              })
              .catch((e) => notifications.show({ color: 'red', message: say.current(e) }));
          }}
        />
      )}
    </>
  );
}
