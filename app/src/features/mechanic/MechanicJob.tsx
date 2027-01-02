import { Button, Textarea, Text } from '@mantine/core';
import { IconCheck, IconSend2 } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { db } from '../../db/db';
import { formatDateTime } from '../../domain/dates';
import { byPosition, itemTitle } from '../../domain/items';
import { mayGoBack, nextWorkStep, workLines, workShut } from '../../domain/mechanicWork';
import type { JobNote, OrderItem } from '../../domain/types';
import { addMedia, mediaSrc } from '../../services/media';
import { markWork, moveWork } from '../../services/mechanicWork';
import { addNote } from '../../services/notes';
import { List, ListRow, NotFound, PageHeader, PageSkeleton, PlateText, StageBadge, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { PhotoStrip } from '../../ui/PhotoStrip';
import { AccountNotice } from '../account/SyncState';

async function load(id: string) {
  const order = await db.orders.get(id);
  if (!order) return null;
  const [car, items, notes, acts] = await Promise.all([
    db.vehicles.get(order.vehicleId),
    db.items.where('orderId').equals(id).toArray(),
    db.notes.where('orderId').equals(id).toArray(),
    db.inspections.where('orderId').equals(id).toArray(),
  ]);
  const owners = [id, ...acts.map((a) => a.id)];
  const photos = (await db.media.where('ownerId').anyOf(owners).toArray()).filter((m) => m.kind === 'photo').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const ofLines = new Map<string, string[]>();
  for (const m of await db.media.where('ownerId').anyOf(items.map((i) => i.id)).toArray()) if (m.kind === 'photo') ofLines.set(m.ownerId, [...(ofLines.get(m.ownerId) ?? []), m.id]);
  return { order, car, items: items.sort(byPosition), notes: notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt)), photos, ofLines };
}

const about = (i: OrderItem) => [i.qty !== 1 ? `× ${i.qty}` : '', i.partNumber, i.detail].filter(Boolean).join(' · ') || undefined;

/** A voice message or a film: its file by its own address, when it is asked to play. */
function Played({ note }: { note: JobNote }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let alive = true;
    if (note.mediaId) void mediaSrc(note.mediaId).then((u) => alive && setSrc(u));
    return () => {
      alive = false;
    };
  }, [note.mediaId]);
  if (!src) return null;
  return note.kind === 'video' ? <video className="mech-video" src={src} controls playsInline preload="metadata" /> : <audio className="mech-audio" src={src} controls preload="metadata" />;
}

export function MechanicJob() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction({ exclusive: true });
  const saving = useAction();
  const [text, setText] = useState('');
  const job = useLiveQuery(() => load(id), [id]);
  if (job === undefined) return <PageSkeleton variant="detail" />;
  if (!job) return <NotFound />;
  const { order, car, items, notes, photos, ofLines } = job;
  const step = nextWorkStep(order, items);
  const shut = workShut(order);
  const { agreed, waiting } = workLines(items);
  const move = (back = false) =>
    run(async () => {
      const { to, undo } = await moveWork(id, back);
      haptic('success');
      undoToast(t(`stage.${to}`), t('common.undo'), () => void saving.run(undo));
    });
  return (
    <>
      <PageHeader back="/" title={car ? `${car.make} ${car.model}` : t('order.title')} under={`№${order.number}`} subtitle={`№${order.number}`} />
      <AccountNotice />
      <div className="mech-head">
        <StageBadge stage={order.stage} />
        {car && <PlateText plate={car.plate} size="md" />}
        {car?.vin && <span className="mech-vin selectable">{car.vin}</span>}
      </div>
      {order.complaint && (
        <Text className="selectable" size="md" mt="sm" style={{ whiteSpace: 'pre-wrap' }} data-mech-complaint>
          {order.complaint}
        </Text>
      )}
      {step && (
        <Button fullWidth size="lg" mt="md" loading={busy} onClick={() => void move()} data-mech-step={step.to}>
          {t(`mechApp.to.${step.to as 'ready'}`)}
        </Button>
      )}
      {mayGoBack(order) && (
        <Button fullWidth size="lg" variant="subtle" color="gray" mt={step ? 4 : 'md'} disabled={busy} onClick={() => void move(true)} data-mech-back>
          {t('mechApp.back')}
        </Button>
      )}
      {agreed.length > 0 && (
        <>
          <div className="group-title mech-group">{t('mechApp.lines')}</div>
          <List>
            {agreed.map((i) => (
            <ListRow
              key={i.id}
              left={
                <button type="button" className="mech-check" role="checkbox" aria-checked={i.done} aria-label={`${t('mechApp.done')}: ${itemTitle(i, lang)}`} disabled={shut} onClick={() => (haptic('selection'), void saving.run(() => markWork(i.id, !i.done)))} data-mech-done={i.id}>
                  <IconCheck size={18} stroke={3} aria-hidden />
                </button>
              }
              title={itemTitle(i, lang)}
              titleClamp={0}
              subtitle={about(i)}
              below={ofLines.has(i.id) ? <PhotoStrip photos={ofLines.get(i.id)!.map((m) => ({ id: m }))} /> : undefined}
              dim={i.done}
            />
            ))}
          </List>
        </>
      )}
      {/* (not agreed yet: to be known of, not done — no circle to tap) */}
      {waiting.length > 0 && (
        <>
          <div className="group-title mech-group">{t('mechApp.notAgreed')}</div>
          <List>
            {waiting.map((i) => (
              <ListRow key={i.id} title={<span data-mech-waits={i.id}>{itemTitle(i, lang)}</span>} titleClamp={0} subtitle={about(i)} dim />
            ))}
          </List>
        </>
      )}
      {(photos.length > 0 || !shut) && (
        <>
          <div className="group-title mech-group">{t('mechApp.photos')}</div>
          <PhotoStrip
            name="mech"
            photos={photos.map((m) => ({ id: m.id }))}
            addLabel={t('mechApp.photo')}
            onAdd={shut ? undefined : (files) => void saving.run(async () => void (await Promise.all(files.map((file) => addMedia({ ownerType: 'order', ownerId: id, slot: 'photo', file })))))}
          />
        </>
      )}
      <div className="group-title mech-group">{t('mechApp.notes')}</div>
      <form
        className="mech-note"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void saving.run(async () => (await addNote(id, { text }), setText('')));
        }}
      >
        <Textarea aria-label={t('mechApp.note')} placeholder={t('mechApp.note')} value={text} onChange={(e) => setText(e.currentTarget.value)} autosize minRows={1} maxRows={6} data-mech-note />
        <Button type="submit" px="sm" disabled={!text.trim()} aria-label={t('mechApp.send')} data-mech-note-go>
          <IconSend2 size={20} />
        </Button>
      </form>
      <ul className="mech-notes">
        {notes.map((n) => (
          <li key={n.id} data-mech-noted={n.id}>
            {n.text && (
              <Text className="selectable" style={{ whiteSpace: 'pre-wrap' }}>
                {n.text}
              </Text>
            )}
            {n.kind === 'photo' && n.mediaId && <PhotoStrip photos={[{ id: n.mediaId }]} />}
            {(n.kind === 'voice' || n.kind === 'video') && <Played note={n} />}
            <Text size="xs" c="dimmed" className="tnum">
              {formatDateTime(n.createdAt)}
            </Text>
          </li>
        ))}
      </ul>
    </>
  );
}
