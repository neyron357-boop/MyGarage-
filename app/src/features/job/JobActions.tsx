import { Modal } from '@mantine/core';
import type { Icon } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

/*
 * What can happen to a job, as tiles: a symbol, a word under it — in the sheet of «…», and on a PC beside the job.
 */

export interface Tile {
  key: string;
  icon: Icon;
  color?: string;
  onClick: () => void;
}

/** Each tile in its own colour (on a PC and in the dark they are the text's colour; red stays with the tile that warns). */
const TILE_COLOR: Record<string, string> = {
  customer: 'blue',
  whatsapp: 'green',
  toWork: 'green',
  toClient: 'teal',
  car: 'indigo',
  driver: 'violet',
  docs: 'yellow',
  scanner: 'cyan',
  diag: 'red',
  due: 'yellow',
  day: 'indigo',
  remind: 'cobalt',
  invoice: 'grape',
  quote: 'grape',
  select: 'teal',
  amend: 'grape',
  owner: 'green',
};
const toneOf = (x: Tile) => x.color ?? TILE_COLOR[x.key] ?? 'cobalt';

function TileButton({ x, onPick, className = 'action-tile' }: { x: Tile; onPick?: () => void; className?: string }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={className}
      // (v1.20.6: on a PC the symbols are the text's colour, the tile's own only where it warns — desk.css)
      data-tone={toneOf(x)}
      data-tile={x.key}
      onClick={() => {
        onPick?.();
        x.onClick();
      }}
    >
      <span className="tile-icon" style={{ '--c': `var(--mantine-color-${toneOf(x)}-6)` } as React.CSSProperties}>
        <x.icon size={22} stroke={1.8} aria-hidden />
      </span>
      <span>{t(`job.more.${x.key}`)}</span>
    </button>
  );
}

/** The tiles in one grid (a PC, beside the job). */
export function ActionTiles({ tiles }: { tiles: Tile[] }) {
  return (
    <div className="action-tiles">
      {tiles.map((x) => (
        <TileButton key={x.key} x={x} />
      ))}
    </div>
  );
}

/** What leaves the garage, in the order it is needed; the rest of the job's own actions follow in theirs. */
const SENT = ['invoice', 'quote', 'statement', 'groups', 'report', 'carPage', 'share', 'show', 'whatsapp', 'toWork', 'toClient', 'owner'];
/** The last ones, quiet and apart: a refusal, the job deleted. */
const LAST = ['refuse', 'remove'];

/**
 * «…» of a job (v1.108, the owner's note №123: «сделай их не такими большими, пересобрать дизайн этого блока, максимально компактно
 * и красиво» — nineteen tiles, three in a row, a screen and a half tall): four in a row, a small symbol and its word — what goes out
 * of the garage in one white block, the job's own actions in the next, «Отказ» and «Удалить» as quiet words at the foot. What is about
 * the car and the customer is on the «Машина» tab, what is sent to whom — in «＋».
 */
export function JobActionsSheet({ opened, onClose, tiles }: { opened: boolean; onClose: () => void; tiles: Tile[] }) {
  const { t } = useTranslation();
  const pick = (keys: string[]) => keys.map((k) => tiles.find((x) => x.key === k)).filter((x): x is Tile => !!x);
  const sent = pick(SENT);
  const last = pick(LAST);
  const own = tiles.filter((x) => !SENT.includes(x.key) && !LAST.includes(x.key));
  return (
    // «Действия» (Л19: «Ещё» was the tab, this sheet and the customer's fold at once).
    <Modal opened={opened} onClose={onClose} title={t('job.actionsTitle')} classNames={{ content: 'sheet-grouped' }}>
      <div className="job-acts" data-job-acts>
        {[sent, own]
          .filter((g) => g.length > 0)
          .map((g) => (
            <div key={g[0].key} className="job-acts-card">
              {g.map((x) => (
                <TileButton key={x.key} x={x} onPick={onClose} className="action-tile job-act" />
              ))}
            </div>
          ))}
        {last.length > 0 && (
          <div className="job-acts-last">
            {last.map((x) => (
              <TileButton key={x.key} x={x} onPick={onClose} className="action-tile job-act-word" />
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
