import { ActionIcon } from '@mantine/core';
import { IconCamera } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { LedgerEntry } from '../../domain/ledger';
import { paperKindOf } from '../../services/paperScan';
import { addProofs, entryProofs, removeProof, takesProofs } from '../../services/proofs';
import { useAction } from '../../ui/hooks';
import { PhotoStrip } from '../../ui/PhotoStrip';

/**
 * Photos kept with money in or out — the receipt, the supplier's invoice, a card slip, a transfer screenshot:
 * a row of thumbnails and a tile to add more. A wrong one goes from the full-screen view. A payment of a credit (v1.130, the owner's
 * note №151: «нету добавленного ранее инвойса, нужно его добавить, чтобы мог посмотреть») shows the invoice of what it pays for first —
 * it is the purchase's: seen here, taken off only there.
 */
export function Proofs({ entry, onSaving, shown }: { /** v1.163: only the photos there are — the operation's sheet adds by its camera (`ProofCamera`). */ shown?: boolean; entry: Pick<LedgerEntry, 'id' | 'source'> & Partial<Pick<LedgerEntry, 'date' | 'vendor' | 'credit' | 'receiptMediaId'>>; /** A photo is being saved, or taken off, right now (v1.119). */ onSaving?: (id: string, on: boolean) => void }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const save = async <T,>(fn: () => Promise<T>) => {
    onSaving?.(entry.id, true);
    await run(fn);
    onSaving?.(entry.id, false);
  };
  const list = useLiveQuery(() => entryProofs(entry), [entry.id, entry.credit?.expenseId]);
  // On top of the sheet (v0.77): its place is kept while the photos are read — the sheet does not jump under them.
  if (!list)
    return (shown ? entry.receiptMediaId : takesProofs(entry)) ? (
      <div className="strip-row" aria-hidden>
        <span className="strip-tile" style={{ visibility: 'hidden' }} />
      </div>
    ) : null;
  return (
    <PhotoStrip
      name="proof"
      photos={list.map((m) => ({ id: m.id, removable: m.slot === 'proof' && m.ownerId === entry.id, paper: paperKindOf(m) }))}
      // Papers printable as scans (v1.67, note №51); shown as taken (v1.91, №77).
      papers={['Scan', entry.vendor, entry.date].filter(Boolean).join(' - ')}
      onAdd={!shown && takesProofs(entry) ? (files) => void save(() => addProofs(entry, files)) : undefined}
      onRemove={(p) => void save(() => removeProof(p.id))}
      addLabel={t('ledger.proof')}
      addAria={t('ledger.addProof')}
    />
  );
}

/** The camera at the foot of an operation's sheet (v1.163): a photo of the paper, or one from the phone — as the strip's own tile took them. */
export function ProofCamera({ entry }: { entry: Pick<LedgerEntry, 'id' | 'source'> }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const input = useRef<HTMLInputElement>(null);
  if (!takesProofs(entry)) return null;
  return (
    <>
      <ActionIcon size={52} radius="xl" variant="light" color="gray" aria-label={t('ledger.addProof')} loading={busy} onClick={() => input.current?.click()} data-entry-camera>
        <IconCamera size={22} stroke={2} />
      </ActionIcon>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-photo-input="proof"
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (files.length) void run(() => addProofs(entry, files));
        }}
      />
    </>
  );
}
