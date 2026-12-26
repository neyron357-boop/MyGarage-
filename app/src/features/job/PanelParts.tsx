import { ActionIcon, Button } from '@mantine/core';
import { IconArrowRight, IconBrandWhatsapp, IconDots, IconFileInvoice, IconFileTypePdf, IconPhone, IconUserPlus } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '../../ui/components';
import type { Tile } from './JobActions';

/*
 * The job at the right of the PC board's list (v1.125, features/board/BoardSplit.tsx; the design the owner chose —
 * e2e/design/keep/c/Board-split.dc.html): its head and its foot. What is between them is the job's own screen (JobPage.tsx).
 */

/** The car, whose it is, the job's number — and what is reached for most: the call, the chat, the paper, «…», the whole job. */
export function PanelHead({
  title,
  plate,
  who,
  onWho,
  number,
  tel,
  wa,
  paper,
  onMore,
  route,
  onOpen,
}: {
  title: ReactNode;
  plate: ReactNode;
  /** The company, the person or their number; nothing — the customer is added from here. */
  who: string;
  onWho?: () => void;
  number: ReactNode;
  tel?: string;
  /** The chat in the app, or WhatsApp's own link while the garage's is not linked. */
  wa?: string | (() => void);
  /** The invoice, else the quote, as its tile opens it. */
  paper?: Tile;
  onMore: () => void;
  route: string;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  return (
    <header className="jp-head">
      <div className="jp-names">
        <h2 className="jp-title dt-clip">{title}</h2>
        <div className="jp-sub">
          {plate}
          {who ? (
            <button type="button" className="jp-who dt-clip" onClick={onWho} disabled={!onWho}>
              {who}
            </button>
          ) : onWho ? (
            <button type="button" className="jp-who jp-who-add" onClick={onWho} data-add-client>
              <IconUserPlus size={15} stroke={2} aria-hidden />
              {t('job.addClient')}
            </button>
          ) : null}
          <span className="jp-number tnum dt-clip">{number}</span>
        </div>
      </div>
      <div className="jp-acts">
        {tel && (
          <ActionIcon component="a" href={`tel:${tel}`} variant="default" radius="xl" size={34} aria-label={t('customer.call')} data-jp="call">
            <IconPhone size={18} stroke={1.9} />
          </ActionIcon>
        )}
        {typeof wa === 'string' ? (
          <ActionIcon component="a" href={wa} target="_blank" rel="noopener" variant="default" radius="xl" size={34} aria-label="WhatsApp" data-jp="wa">
            <IconBrandWhatsapp size={18} stroke={1.9} />
          </ActionIcon>
        ) : wa ? (
          <ActionIcon variant="default" radius="xl" size={34} aria-label="WhatsApp" onClick={wa} data-jp="wa">
            <IconBrandWhatsapp size={18} stroke={1.9} />
          </ActionIcon>
        ) : null}
        {paper && (
          <ActionIcon variant="default" radius="xl" size={34} aria-label={t(paper.key === 'invoice' ? 'job.more.invoice' : 'job.more.quote')} onClick={paper.onClick} data-jp="paper">
            {paper.key === 'invoice' ? <IconFileInvoice size={18} stroke={1.9} /> : <IconFileTypePdf size={18} stroke={1.9} />}
          </ActionIcon>
        )}
        <ActionIcon variant="default" radius="xl" size={34} aria-label={t('common.more')} onClick={onMore} data-jp="more">
          <IconDots size={18} stroke={2} />
        </ActionIcon>
        <Button variant="default" radius="xl" size="compact-md" className="jp-open" rightSection={<IconArrowRight size={16} stroke={2} />} data-route={route} onClick={onOpen} data-jp="open">
          {t('common.open')}
        </Button>
      </div>
    </header>
  );
}

export interface PanelTotal {
  label: string;
  fils: number;
  /** The VAT in it; or that the sum is not the job's. */
  note?: string;
}

/** What the job comes to, and its next step. */
export function PanelFoot({ total, full, children }: { total?: PanelTotal; /** Lines being picked: the row of buttons takes it all. */ full?: boolean; children?: ReactNode }) {
  return (
    <footer className="jp-foot" data-full={full || undefined}>
      {total && (
        <div className="jp-total" data-jp-total>
          <span className="jp-total-label">{total.label}</span>
          <span className="jp-total-sum">
            <Money fils={total.fils} display roll />
          </span>
          {total.note && <span className="jp-total-note tnum">{total.note}</span>}
        </div>
      )}
      {children}
    </footer>
  );
}
