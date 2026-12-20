import { Document, Page, Text, View } from '@react-pdf/renderer';
import { carOf, diagTitle, mileageOf, type MileageRead } from '../domain/scanDiag';
import type { ScanDiag, Settings } from '../domain/types';
import { renderDoc } from './documents';
import { COLOR, GarageHeader, TitleBar } from './garage';

/*
 * A scanner diagnostic on paper (v1.102, «Export PDF» in «Диагностика»): the car as LAUNCH and its VIN_INFO said it, the session,
 * each unit checked and its codes with LAUNCH's own descriptions and statuses — nothing interpreted. In English with the Arabic title,
 * as the garage's documents are.
 */

const row = { flexDirection: 'row', paddingVertical: 2.5, borderBottomWidth: 0.4, borderBottomColor: '#d0d0d0' } as const;

function Pair({ k, v }: { k: string; v?: string | null }) {
  return (
    <View style={{ flexDirection: 'row', width: '50%', paddingVertical: 2 }}>
      <Text style={{ width: 82, color: '#555' }}>{k}</Text>
      <Text style={{ flex: 1, fontWeight: 'bold' }}>{v?.trim() ? v : '—'}</Text>
    </View>
  );
}

const mileText = (m: MileageRead) => (m.raw ? `${m.raw}${m.unit !== 'unknown' ? ` ${m.unit}` : ''}${m.doubt && m.doubt !== 'empty' ? ' (doubtful)' : ''}` : '');

export async function renderScanDiag(d: ScanDiag, settings: Settings, unit: MileageRead['unit']): Promise<Blob> {
  const c = carOf(d);
  const bySystem = new Map<number | null, ScanDiag['dtcs']>();
  for (const x of d.dtcs) if (!x.unknownSystem) bySystem.set(x.systemId, [...(bySystem.get(x.systemId) ?? []), x]);
  const unknown = d.dtcs.filter((x) => x.unknownSystem);
  return renderDoc((fam) => (
    <Document title={`Diagnostic ${d.vin ?? d.vid}`}>
      <Page size="A4" style={{ fontSize: 9, paddingTop: 34, paddingHorizontal: 34, paddingBottom: 40, fontFamily: fam }}>
        <GarageHeader s={settings} compact />
        <TitleBar en="VEHICLE DIAGNOSTIC REPORT" ar="تقرير فحص المركبة" />
        <Text style={{ fontSize: 13, fontWeight: 'bold', marginTop: 10, color: COLOR.head }}>{diagTitle(d)}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
          <Pair k="VIN" v={d.vin ?? d.vehicle?.vin} />
          <Pair k="Date" v={d.startedRaw} />
          <Pair k="Make" v={c.make} />
          <Pair k="Model" v={c.model} />
          <Pair k="Year" v={c.year.raw} />
          <Pair k="Engine" v={c.engine} />
          <Pair k="Displacement" v={c.displacement} />
          <Pair k="Cylinders" v={c.cylinders} />
          <Pair k="Mileage" v={mileText(mileageOf(d.vehicle?.mileage, unit))} />
          <Pair k="Plate" v={c.plate} />
          <Pair k="Units checked" v={String(d.systems.length)} />
          <Pair k="Fault codes" v={String(d.dtcs.length)} />
        </View>
        {d.vehicle?.path ? <Text style={{ fontSize: 7.5, color: '#666', marginTop: 4 }}>{d.vehicle.path}</Text> : null}
        <View style={{ marginTop: 12 }}>
          {d.systems.map((s) => {
            const codes = bySystem.get(s.id) ?? [];
            return (
              <View key={`${s.id}`} wrap={false} style={{ marginBottom: 6 }}>
                <Text style={{ fontWeight: 'bold', fontSize: 9.5, backgroundColor: '#f0f0f0', padding: 3 }}>
                  {s.name ?? s.nameId ?? `#${s.id}`} · {codes.length ? `${codes.length} code${codes.length > 1 ? 's' : ''}` : 'no codes'}
                </Text>
                {codes.map((x) => (
                  <View key={`${x.id}`} style={row}>
                    <Text style={{ width: 70, fontWeight: 'bold' }}>{x.code ?? ''}</Text>
                    <Text style={{ flex: 1 }}>{(x.description ?? '').trim()}</Text>
                    <Text style={{ width: 120, color: '#555' }}>{(x.status ?? '').trim().replace(/\n/g, ' · ')}</Text>
                  </View>
                ))}
              </View>
            );
          })}
          {unknown.length ? (
            <View wrap={false} style={{ marginBottom: 6 }}>
              <Text style={{ fontWeight: 'bold', fontSize: 9.5, backgroundColor: '#f0f0f0', padding: 3 }}>Unknown system · {unknown.length}</Text>
              {unknown.map((x) => (
                <View key={`${x.id}`} style={row}>
                  <Text style={{ width: 70, fontWeight: 'bold' }}>{x.code ?? ''}</Text>
                  <Text style={{ flex: 1 }}>{(x.description ?? '').trim()} (SystemID {x.systemId})</Text>
                  <Text style={{ width: 120, color: '#555' }}>{(x.status ?? '').trim()}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
        <Text style={{ fontSize: 7.5, color: '#666', marginTop: 8 }}>
          Read from the LAUNCH X431 diagnostic history{d.scannerName ? ` (${d.scannerName})` : ''}. Codes and statuses as reported by the scanner.
        </Text>
      </Page>
    </Document>
  ));
}
