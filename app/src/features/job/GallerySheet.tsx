import { Modal } from '@mantine/core';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { GALLERY_KINDS, type GalleryItem } from '../../domain/jobGallery';
import { useMoreRows } from '../../ui/moreRows';
import { ShotTile } from './HistoryFeed';

/**
 * Every photo and video of the job (v1.108, the owner's note №121), by what they are of: the car, the parts, the notes, the chats, the
 * damage, the car's papers — the newest first in each. A tap: the photo on the whole screen (all of them, one after another), a video
 * plays.
 */
export function GallerySheet({ opened, onClose, items, onPhoto, onFilm }: { opened: boolean; onClose: () => void; items: GalleryItem[]; onPhoto: (id: string) => void; onFilm: (id: string, url: string, round?: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <Modal opened={opened} onClose={onClose} size="lg" title={`${t('feed.media')} · ${items.length}`}>
      <Groups items={items} onPhoto={onPhoto} onFilm={onFilm} />
    </Modal>
  );
}

const Groups = memo(function Groups({ items, onPhoto, onFilm }: { items: GalleryItem[]; onPhoto: (id: string) => void; onFilm: (id: string, url: string, round?: boolean) => void }) {
  const { t } = useTranslation();
  const { limit, more } = useMoreRows(items.length, '', 36);
  let left = limit;
  return (
    <div className="gal" data-gallery={items.length}>
      {GALLERY_KINDS.map((k) => {
        const list = items.filter((x) => x.kind === k);
        if (!list.length || left <= 0) return null;
        const shown = list.slice(0, left);
        left -= shown.length;
        return (
          <section key={k} data-gallery-kind={k}>
            <h3 className="hf-head">
              {t(`feed.of.${k}`)}
              <span className="hf-count">{list.length}</span>
            </h3>
            <div className="gal-grid">
              {shown.map((m) => (
                <ShotTile key={m.id} id={m.id} video={m.video} round={m.round} seconds={m.seconds} label={m.title || t(`feed.of.${k}`)} onPhoto={onPhoto} onFilm={onFilm} />
              ))}
            </div>
          </section>
        );
      })}
      {more()}
    </div>
  );
});
