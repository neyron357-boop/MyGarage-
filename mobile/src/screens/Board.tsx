import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';
import { db } from '../../../app/src/db/db';
import { formatPlate } from '../../../app/src/domain/plates';
import { visitCovers } from '../../../app/src/services/cover';
import { phaseOf } from '../../../app/src/services/flow';
import { bundleAmountDue, loadRowBundles, startRead, type OrderBundle } from '../../../app/src/services/orders';
import { useGo } from '../go';
import { CarLine, CarRow, Head, RoundButton } from '../ui/parts';
import { useColors } from '../ui/theme';

/** The cars in the workshop, newest first — the frame of the board: its tabs, search, order and status words come with portion 4. */
async function read() {
  const from = startRead();
  const orders = await db.orders.where('stage').noneOf(['closed', 'cancelled']).toArray();
  const jobs = (await loadRowBundles(orders, from)).filter((b): b is OrderBundle => !!b).sort((a, b) => b.order.number - a.order.number);
  return { jobs, covers: await visitCovers(jobs.map((b) => b.order)) };
}

export function Board({ onShown }: { onShown?: (jobs: number) => void }) {
  const { t } = useTranslation();
  const c = useColors();
  const go = useGo();
  const data = useLiveQuery(read, []);
  return (
    <View style={{ flex: 1, backgroundColor: c.canvas }}>
      <Head title={t('nav.board')}>
        <RoundButton icon="ellipsis" label={t('nav.more')} onPress={() => go('More')} />
      </Head>
      <FlatList
        data={data?.jobs ?? []}
        keyExtractor={(b) => b.order.id}
        contentInsetAdjustmentBehavior="automatic"
        ItemSeparatorComponent={CarLine}
        onContentSizeChange={() => data?.jobs.length && onShown?.(data.jobs.length)}
        renderItem={({ item: b }) => (
          <CarRow
            photo={data?.covers.get(b.order.id)}
            name={[b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ') || `№${b.order.number}`}
            line={[formatPlate(b.vehicle.plate), b.customer.name].filter(Boolean).join(' · ')}
            fils={bundleAmountDue(b)}
            phase={phaseOf(b)}
          />
        )}
      />
    </View>
  );
}
