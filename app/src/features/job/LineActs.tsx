import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconShoppingCart, IconTruck, type Icon } from '@tabler/icons-react';

/** What is done with the lines at once, in its own place: a sign by the lines' tabs, or a button of the «Итого» card. */
export function LineAct({ act, icon: I, label, badge, pale, onClick, children }: { act: string; icon: Icon; label: string; badge?: string; pale?: boolean; onClick: () => void; children?: ReactNode }) {
  return (
    <button type="button" className={children ? 'sum-act' : 'line-act'} aria-label={label} aria-description={badge} data-pale={pale || undefined} onClick={onClick} data-line-act={act}>
      <I size={children ? 20 : 23} stroke={1.9} aria-hidden />
      {children && <span>{children}</span>}
      {badge && (
        <span className="line-act-n tnum" aria-hidden data-line-act-n>
          {badge}
        </span>
      )}
    </button>
  );
}

/**
 * v1.158 (the owner's №41: «По своим местам») — at the right of the lines' tabs on a phone: the truck — the suppliers, how many of those
 * asked have answered on it («3/4»; nobody asked — no number); the cart — the order, pale while the customer has agreed to none of it
 * (it opens all the same: the sheet says what is missing); nothing to order, or «Закупка» stands over the agreed part — no cart.
 */
export function LineActs({ onAsk, answers, onBuy, unagreed }: { onAsk?: () => void; answers?: { of: number; answered: number }; onBuy?: () => void; unagreed?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="line-acts" data-line-acts>
      {onAsk && <LineAct act="suppliers" icon={IconTruck} label={t('ask.title')} badge={answers && `${answers.answered}/${answers.of}`} onClick={onAsk} />}
      {onBuy && <LineAct act="buy" icon={IconShoppingCart} label={t('buy.title')} pale={unagreed} onClick={onBuy} />}
    </div>
  );
}
