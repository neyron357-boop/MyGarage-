import { Button, Loader, TextInput } from '@mantine/core';
import { IconBrandWhatsapp, IconCheck, IconX } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { formatPhone, normalizePhone } from '../../domain/phone';
import { waCandidates, waTarget } from '../../domain/supplierWa';
import { recheckSupplierWa, setSupplierWa } from '../../services/supplierWa';
import { waCan } from '../../services/whatsapp';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';

/**
 * A supplier's WhatsApp on its card (v1.08): the number its messages go to and whether WhatsApp has it; «Проверить» — its
 * numbers asked (and its invoices' numbers); every number it has as a chip — on WhatsApp ✓, not ✗, a tap makes it the one; the
 * number typed by hand is the one (no check needed).
 */
export function SupplierWaRow({ id }: { id: string }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const s = useLiveQuery(() => db.suppliers.get(id), [id]);
  const [typed, setTyped] = useState('');
  useEffect(() => setTyped(s?.whatsapp ? formatPhone(s.whatsapp) : ''), [s?.whatsapp]);
  if (!s) return null;
  const w = waTarget(s);
  const all = waCandidates(s);
  const check = () =>
    void run(async () => {
      // every number asked again now
      const r = await recheckSupplierWa(id);
      haptic(r.state === 'ok' ? 'success' : 'light');
    });
  const save = () => {
    const now = typed.trim();
    if ((normalizePhone(now) ?? now) === (s.whatsapp ?? '')) return;
    void run(() => setSupplierWa(id, now || undefined));
  };
  return (
    <>
      <div className="ios-row supplier-wa" data-supplier-wa={w.state}>
        <span className="label">WhatsApp</span>
        <div className="value" style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
          <TextInput aria-label="WhatsApp" type="tel" placeholder={w.to ? formatPhone(w.to) : '05X XXX XXXX'} value={typed} onChange={(e) => setTyped(e.currentTarget.value)} onBlur={save} />
        </div>
      </div>
      <div className="ios-row supplier-wa-state">
        <span className="supplier-wa-words" data-wa-state={w.state}>
          {w.state === 'ok' ? (
            <>
              <IconBrandWhatsapp size={15} stroke={2} aria-hidden />
              {s.waBy === 'hand' ? t('supWa.hand') : t('supWa.okNumber', { number: formatPhone(w.to!) })}
            </>
          ) : (
            // A status, not an empty field (Л18): its symbol, small and grey.
            <>
              <IconBrandWhatsapp size={15} stroke={2} aria-hidden />
              {w.state === 'none' ? t('supWa.noneLong') : t('supWa.unknown')}
            </>
          )}
        </span>
        {waCan() && (
          <Button size="compact-sm" variant="light" onClick={check} disabled={busy} leftSection={busy ? <Loader size={14} /> : undefined} data-supplier-wa-check>
            {t('supWa.check')}
          </Button>
        )}
      </div>
      {all.length > 1 && (
        <div className="ios-row">
          <div className="chip-row wrap" aria-label={t('supWa.numbers')} data-supplier-wa-numbers>
            {all.map((n) => {
              const c = s.waChecks?.[n];
              return (
                <button key={n} type="button" className="chip" data-active={w.to === n} onClick={() => void run(() => setSupplierWa(id, n))}>
                  {c ? c.ok ? <IconCheck size={14} stroke={2.6} color="var(--mantine-color-green-7)" aria-hidden /> : <IconX size={14} stroke={2.6} color="var(--mantine-color-orange-7)" aria-hidden /> : null}
                  {formatPhone(n)}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
