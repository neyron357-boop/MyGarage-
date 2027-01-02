import type { TFunction } from 'i18next';
import type { JobStatus } from '../../domain/jobStatus';
import { mechanicSaid } from '../../domain/mechanicWork';
import type { Order } from '../../domain/types';
import { accountNow } from '../../services/sync/identity';

/**
 * «Механик: готово» — in the place of «В работе» on the board and the job's head, since he said it. Only in a garage of the commercial
 * server: nobody else has a mechanic's app (features/mechanic). The status itself (domain/jobStatus.ts) is the facts' own, as it was.
 */
export function mechanicWord(t: TFunction, order: Pick<Order, 'stage' | 'stageChangedAt'>, st: JobStatus): { words: string; st: JobStatus } | undefined {
  const said = accountNow() ? mechanicSaid(order, st) : undefined;
  return said && { words: t(`mechApp.said.${said}`), st: { ...st, since: order.stageChangedAt ?? st.since } };
}
