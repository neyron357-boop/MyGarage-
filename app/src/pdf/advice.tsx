import { Page, Text, View } from '@react-pdf/renderer';
import { adviceLines } from '../domain/lineGroups';
import { tidyDetail } from '../domain/lineDetail';
import { itemAmounts, itemTitle } from '../domain/items';
import { formatPlate, hasPlate } from '../domain/plates';
import type { Order, OrderItem, Settings, Vehicle } from '../domain/types';
import { aed, Ar, COLOR, GarageFooter, GarageHeader, TitleBar } from './garage';

/*
 * The job's recommendations on a page of their own (v1.63, the owner 09/12: «эти рекомендации нужно, чтобы они отображались в смете
 * и в инвойсе, как вторая страница»): after the quote or the invoice — what the garage advises for the car, each line its name, its
 * words, how many and its price only when the manager put one (no price — «—»: a recommendation is not priced until he asks). Never
 * in a total. None — no page.
 */

export interface AdviceRow {
  name: string;
  detail?: string;
  qty: number;
  /** With VAT; none — not priced. */
  gross?: number;
}

/** The recommendations of a job as the page prints them (none — no page). */
export function adviceRows(order: Pick<Order, 'lineGroups'>, items: OrderItem[]): AdviceRow[] {
  return adviceLines(order, items).map((i) => ({
    name: itemTitle(i, 'en'),
    ...(tidyDetail(i.detail) ? { detail: tidyDetail(i.detail) } : {}),
    qty: i.qty || 1,
    ...(i.unitPriceFils > 0 ? { gross: itemAmounts(i).gross } : {}),
  }));
}

const W = { no: 18, qty: 40, price: 92 };

/** The page (A4, as the quote's): the garage's head, «RECOMMENDATIONS», the car, the lines, a word that they are not in the total. */
export function AdvicePage({ fam, settings, vehicle, number, rows }: { fam: string; settings: Settings; vehicle: Vehicle; number: string | number; rows: AdviceRow[] }) {
  if (!rows.length) return null;
  const car = [[vehicle.make, vehicle.model].filter(Boolean).join(' '), hasPlate(vehicle.plate) ? formatPlate(vehicle.plate, 'en') : ''].filter(Boolean).join(' · ');
  const priced = rows.some((r) => r.gross);
  return (
    <Page size="A4" style={{ fontFamily: fam, fontSize: 9, color: '#000', paddingTop: 42, paddingHorizontal: 34.5, paddingBottom: 48 }}>
      <GarageHeader s={settings} />
      <TitleBar en="RECOMMENDATIONS" ar="توصيات" />
      <View style={{ marginTop: 12, marginBottom: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={{ fontSize: 9.5, fontWeight: 'bold', color: COLOR.strong }}>{car}</Text>
        <Text style={{ fontSize: 9, color: COLOR.head }}>Job {number}</Text>
      </View>
      <Text style={{ fontSize: 8.6, color: COLOR.label, marginBottom: 10 }}>What we recommend for your car. Not included in the total — ask us and we will prepare a quote.</Text>
      <View style={{ flexDirection: 'row', borderBottomWidth: 0.8, borderColor: COLOR.rule, paddingBottom: 4 }}>
        <Text style={{ width: W.no, fontSize: 8.6, fontWeight: 'bold' }}>#</Text>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, flexDirection: 'row', alignItems: 'baseline' }}>
          <Text style={{ fontSize: 8.6, fontWeight: 'bold' }}>Description{'  '}</Text>
          <Ar size={8.6} bold>
            الوصف
          </Ar>
        </View>
        <Text style={{ width: W.qty, fontSize: 8.6, fontWeight: 'bold', textAlign: 'center' }}>Qty</Text>
        {priced ? <Text style={{ width: W.price, fontSize: 8.6, fontWeight: 'bold', textAlign: 'right' }}>Price incl. VAT</Text> : null}
      </View>
      {rows.map((r, k) => (
        <View key={k} wrap={false} style={{ flexDirection: 'row', borderBottomWidth: 0.6, borderColor: COLOR.rowRule, paddingVertical: 5 }}>
          <Text style={{ width: W.no, fontSize: 9.4, color: COLOR.head }}>{k + 1}</Text>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
            <Text style={{ fontSize: 9.6 }}>{r.name}</Text>
            {r.detail ? <Text style={{ fontSize: 7.8, color: '#6b7280', marginTop: 1.5 }}>{r.detail}</Text> : null}
          </View>
          <Text style={{ width: W.qty, fontSize: 9.4, textAlign: 'center' }}>{r.qty}</Text>
          {priced ? <Text style={{ width: W.price, fontSize: 9.4, textAlign: 'right' }}>{r.gross ? aed(r.gross) : '—'}</Text> : null}
        </View>
      ))}
      <GarageFooter s={settings} />
    </Page>
  );
}
