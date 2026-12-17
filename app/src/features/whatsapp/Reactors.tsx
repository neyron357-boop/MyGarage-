import { Loader, Modal } from '@mantine/core';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiTime, dayShort } from '../../domain/dates';
import type { WaMessage, Who } from '../../domain/whatsapp';
import { waReactors, type WaReactor } from '../../services/whatsapp';
import { useErrorText } from '../../ui/hooks';

/**
 * Who reacted (v1.93, the owner: «нажатие на существующую реакцию открывает список пользователей, поставивших её — как в WhatsApp;
 * исключить случайное добавление своей реакции»): a reaction under a message opens this list — nothing is put by the tap. Each
 * one's name (as the garage knows the number, else as WhatsApp does), the emoji, when; ours first — a tap on it takes it back.
 * Read from WhatsApp Web each time it opens; a server that does not say who — the chips' own numbers.
 */
export function ReactorsSheet({ m, opened, onClose, people, onTakeBack }: { m: WaMessage; opened: boolean; onClose: () => void; people: Map<string, Who>; onTakeBack: (m: WaMessage, e: string) => void }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [got, setGot] = useState<WaReactor[] | null | Error>(null);
  const [only, setOnly] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    waReactors(m).then(
      (r) => live && setGot(r),
      (e) => live && setGot(e instanceof Error ? e : new Error(String(e))),
    );
    return () => {
      live = false;
    };
  }, [m]);
  const reacts = m.reacts ?? [];
  const total = reacts.reduce((s, r) => s + r.n, 0);
  // A server before v1.93 (or WhatsApp not saying): the chips themselves, ours among them.
  const rows: WaReactor[] = useMemo(() => {
    if (Array.isArray(got) && got.length) return got;
    if (!Array.isArray(got)) return [];
    return reacts.flatMap((r) => [...(r.mine ? [{ id: 'me', name: '', phone: '', e: r.e, t: 0, me: true }] : []), ...(r.n - (r.mine ? 1 : 0) > 0 ? [{ id: `n${r.e}`, name: '', phone: '', e: r.e, t: -(r.n - (r.mine ? 1 : 0)), me: false }] : [])]);
  }, [got, reacts]);
  const shown = only ? rows.filter((r) => r.e === only) : rows;
  const whenOf = (ms: number) => {
    const iso = new Date(ms).toISOString();
    const d = dayShort(iso);
    return `${d.word ? t(`common.${d.word}`) : d.text}, ${dubaiTime(iso)}`;
  };
  const nameOf = (r: WaReactor) => (r.me ? t('wa.reactors.you') : (r.phone && people.get(r.phone)?.name) || r.name || (r.phone ? `+${r.phone}` : ''));
  return (
    <Modal opened={opened} onClose={onClose} title={t('wa.reactors.title', { count: total })} data-wa-reactors>
      {reacts.length > 1 && (
        <div className="chip-row wa-reactors-tabs" role="tablist">
          <button type="button" className="chip tap" role="tab" aria-selected={!only} data-active={!only} onClick={() => setOnly(null)}>
            {t('wa.reactors.all')} <span className="count">{total}</span>
          </button>
          {reacts.map((r) => (
            <button key={r.e} type="button" className="chip tap" role="tab" aria-selected={only === r.e} data-active={only === r.e} onClick={() => setOnly(r.e)}>
              {r.e} <span className="count">{r.n}</span>
            </button>
          ))}
        </div>
      )}
      {got === null ? (
        <div className="wa-reactors-wait">
          <Loader size="sm" />
        </div>
      ) : got instanceof Error ? (
        <p className="wa-reactors-note">{errorText(got)}</p>
      ) : (
        <div className="wa-reactors" role="list">
          {shown.map((r, i) =>
            r.me ? (
              <button
                key={`${r.id}${r.e}${i}`}
                type="button"
                role="listitem"
                className="wa-reactor tap"
                data-me
                data-wa-reactor-me
                onClick={() => {
                  onTakeBack(m, r.e);
                  onClose();
                }}
              >
                <span className="wa-reactor-who">
                  <span className="wa-reactor-name">{nameOf(r)}</span>
                  <span className="wa-reactor-sub">{t('wa.reactors.takeBack')}</span>
                </span>
                <span className="wa-reactor-e">{r.e}</span>
              </button>
            ) : (
              <div key={`${r.id}${r.e}${i}`} role="listitem" className="wa-reactor">
                <span className="wa-reactor-who">
                  <span className="wa-reactor-name">{r.t < 0 ? t('wa.reactors.others', { count: -r.t }) : nameOf(r)}</span>
                  {r.t > 0 && <span className="wa-reactor-sub tnum">{whenOf(r.t)}</span>}
                </span>
                <span className="wa-reactor-e">{r.e}</span>
              </div>
            ),
          )}
        </div>
      )}
    </Modal>
  );
}
