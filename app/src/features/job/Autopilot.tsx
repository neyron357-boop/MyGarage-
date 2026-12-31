import { Button, Text } from '@mantine/core';
import { IconSparkles } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatAed } from '../../domain/money';
import { itemTitle } from '../../domain/items';
import { shortSupplier } from '../../domain/suppliers';
import { autopilotOf, askForPrices, askMore, type AutopilotView } from '../../services/autopilot';
import type { OrderBundle } from '../../services/orders';
import { useWaAsks } from '../../services/waConfirm';
import { ListRow } from '../../ui/components';
import { roughText } from './rough';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';

/**
 * A request's autopilot on its job (v0.98, services/autopilot.ts): its one next step, with what it does in sight —
 * «Спросить цены · 3» (whom: the suppliers ranked for the job) → the usual «Проверить и отправить»; «Ждём цены · ответили 1 из 3»;
 * «Осталось назвать цену» (which lines); «Смета готова · 1 250 AED» — sent by «Клиенту» at the bottom (v1.139: one button for it, the owner:
 * «Нижнюю»). Read again as the job changes (a reply priced it, a line added).
 */
export function AutopilotRow({ b, rough, onSheet }: { b: OrderBundle; /** v1.151: nothing could be sent from this device — «Поставщики», each with his chat (wa.me). */ onSheet: () => void; /** About what the whole quote will be, while a part waits for its price (v1.134). */ rough?: number }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction({ exclusive: true });
  const [v, setV] = useState<AutopilotView>();
  // (v1.138: looked at again when a shop asked becomes a silent one)
  const [tick, setTick] = useState(0);
  // (and when a request of this job is prepared, sent or let go in «Проверить и отправить»)
  const waiting = useWaAsks().filter((a) => a.item.ask?.orderId === b.order.id).length;
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    void autopilotOf(b.order.id).then((x) => {
      if (!alive) return;
      setV(x);
      const wait = x?.silentAt ? x.silentAt - Date.now() : 0;
      if (wait > 0 && wait < 24 * 3600_000) timer = window.setTimeout(() => setTick((n) => n + 1), wait + 1000);
    });
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [b, tick, waiting]);
  if (!v || v.step === 'none') return null;
  /** Not sent, and nobody is «спрошен»: said, and the sheet with the ways out by hand. */
  const nowhere = () => {
    notifications.show({ color: 'orange', message: t('ask.notSentAll') });
    onSheet();
  };
  const docLang = b.order.docLanguage ?? 'en';
  const names = (list: { titleEn?: string; titleRu?: string }[]) =>
    list
      .slice(0, 3)
      .map((i) => itemTitle(i, docLang))
      .join(', ') + (list.length > 3 ? ` +${list.length - 3}` : '');
  const about = rough ? t('autopilot.rough', { sum: roughText(rough) }) : '';
  const row = (title: string, subtitle: string | undefined, right?: React.ReactNode) => (
    <ListRow
      left={<IconSparkles size={20} stroke={1.9} color="var(--mantine-color-cobalt-6)" aria-hidden />}
      title={
        <Text span inherit fw={600} data-autopilot={v.step}>
          {title}
        </Text>
      }
      subtitle={subtitle}
      right={right}
    />
  );
  if (v.step === 'ask')
    return row(
      t('autopilot.ask', { n: v.parts.length }),
      [v.suppliers.length ? v.suppliers.map((s) => s.name).join(', ') : t('autopilot.noSuppliers'), about].filter(Boolean).join(' · '),
      v.suppliers.length ? (
        <Button
          size="compact-md"
          variant="light"
          disabled={busy}
          data-autopilot-ask
          onClick={() =>
            run(async () => {
              if ((await askForPrices(b.order.id)).notSent) return nowhere();
              haptic('light');
            })
          }
        >
          {t('autopilot.askGo')}
        </Button>
      ) : undefined,
    );
  if (v.step === 'wait' && v.silent.length)
    return row(
      t('autopilot.silent', { count: v.silent.length }),
      [v.more.length ? v.more.map((s) => shortSupplier(s.name)).join(', ') : t('autopilot.answered', { n: v.answered, of: v.asked }), about].filter(Boolean).join(' · '),
      v.more.length ? (
        <Button
          size="compact-md"
          variant="light"
          disabled={busy}
          data-autopilot-more
          onClick={() =>
            run(async () => {
              const r = await askMore(b.order.id);
              if (r.notSent) return nowhere();
              haptic('light');
              const off = [...r.noNumber, ...r.noWa];
              if (off.length) notifications.show({ color: 'orange', message: t('ask.noWaFor', { names: off.map(shortSupplier).join(', ') }) });
              // (a number just found not on WhatsApp: the next shops instead)
              if (!r.asked) setTick((n) => n + 1);
            })
          }
        >
          {t('autopilot.moreGo', { n: v.more.length })}
        </Button>
      ) : undefined,
    );
  if (v.step === 'wait') return row(t('autopilot.wait'), [t('autopilot.answered', { n: v.answered, of: v.asked }), about].filter(Boolean).join(' · '));
  if (v.step === 'left') return row(t('autopilot.left'), names(v.left));
  return row(
    v.optionTotals ? t('autopilot.quoteOptions', { sums: v.optionTotals.map((f) => formatAed(f, lang)).join(' · ') }) : t('autopilot.quote', { sum: formatAed(v.totalFils, lang) }),
    v.noLabour ? t('autopilot.noLabour') : v.byAnswers ? t('autopilot.quoteHint') : undefined,
  );
}
