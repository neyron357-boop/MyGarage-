import { Document, Page, Text, View } from '@react-pdf/renderer';
import { partPercent, type DiagInput, type DiagLang, type DiagSummary } from '../domain/diagSummary';
import type { DtcExplain } from '../domain/dtcAi';
import { dubaiDate, dubaiTime } from '../domain/dates';
import { carOf, diagTime, diagTitle, mileageOf, statusWords, type MileageRead, type ScanComparison } from '../domain/scanDiag';
import type { ScanDiag, ScanDtc, Settings } from '../domain/types';
import { tFor } from '../i18n';
import { renderDoc } from './documents';
import { COLOR, GarageHeader, TitleBar } from './garage';

/*
 * A scanner diagnostic on paper (v1.102, «Export PDF» in «Диагностика»; v1.105 — the AI's whole picture): the car as LAUNCH and its
 * VIN_INFO said it; the AI's summary and its next step; the comparison with the picked earlier scan of the same VIN (counted, the units
 * not read again named — never «fixed»); the root causes and how the codes are linked; the checks in order; the parts it names with
 * their percentage or N/A (a hypothesis, said so); then each unit checked and its codes with LAUNCH's own words and statuses, the AI's
 * meaning under each. In the report's language (English by default, Russian by the switch — Tinos has Cyrillic), the Arabic title as
 * the garage's documents have; codes, the VIN and units — never translated. Only what this device has — the PDF never asks the AI.
 */

const row = { flexDirection: 'row', paddingVertical: 2.5, borderBottomWidth: 0.4, borderBottomColor: '#d0d0d0' } as const;
const grey = '#555';

function Pair({ k, v }: { k: string; v?: string | null }) {
  return (
    <View style={{ flexDirection: 'row', width: '50%', paddingVertical: 2 }}>
      <Text style={{ width: 82, color: grey }}>{k}</Text>
      <Text style={{ flex: 1, fontWeight: 'bold' }}>{v?.trim() ? v : '—'}</Text>
    </View>
  );
}

function Head({ children }: { children: string }) {
  return <Text style={{ fontWeight: 'bold', fontSize: 10.5, marginTop: 12, marginBottom: 4, color: COLOR.head }}>{children}</Text>;
}

function Small({ children }: { children: string }) {
  return <Text style={{ fontSize: 7.5, color: '#666', marginTop: 3 }}>{children}</Text>;
}

export interface DiagPdfMore {
  lang?: DiagLang;
  before?: ScanDiag;
  cmp?: ScanComparison;
  /** The AI's summary this device has, the input it answered and the scan it compared with (when not `before`). */
  summary?: DiagSummary;
  input?: DiagInput;
  aiBefore?: ScanDiag;
  /** The AI's word on each code (by «CODE|words»). */
  explains?: Map<string, DtcExplain>;
}

const whenOf = (d: ScanDiag) => {
  const t = diagTime(d);
  if (!t) return d.startedRaw ?? '';
  const iso = new Date(t).toISOString();
  const day = dubaiDate(iso);
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)} ${dubaiTime(iso)}`;
};

const keyOf = (x: ScanDtc) => `${(x.code ?? '').trim().toUpperCase()}|${(x.description ?? '').replace(/\s+/g, ' ').trim().toLowerCase()}`;

export async function renderScanDiag(d: ScanDiag, settings: Settings, unit: MileageRead['unit'], more: DiagPdfMore = {}): Promise<Blob> {
  const lang = more.lang ?? 'en';
  const t = tFor(lang);
  const c = carOf(d);
  const m = mileageOf(d.vehicle?.mileage, unit);
  const mileText = m.raw ? `${m.raw}${m.unit !== 'unknown' ? ` ${m.unit}` : ` (${t('scan.doc.unknownUnit')})`}${m.doubt && m.doubt !== 'empty' ? ` (${t('scan.doc.doubtful')})` : ''}` : '';
  const bySystem = new Map<number | null, ScanDiag['dtcs']>();
  for (const x of d.dtcs) if (!x.unknownSystem) bySystem.set(x.systemId, [...(bySystem.get(x.systemId) ?? []), x]);
  const unknown = d.dtcs.filter((x) => x.unknownSystem);
  const s = more.summary;
  const codeOf = new Map((more.input?.codes ?? []).map((x) => [x.key, x.code]));
  const codes = (keys: string[]) => keys.map((k) => codeOf.get(k) ?? '').filter(Boolean).join(', ');
  const cmp = more.cmp;
  const listOf = (xs: ScanDtc[], units: Map<number | null, string>) =>
    xs.map((x) => `${(x.code ?? '').trim()}${x.unknownSystem || !units.get(x.systemId) ? '' : ` (${units.get(x.systemId)})`}`).join(', ');
  const nowUnits = new Map(d.systems.map((u) => [u.id, u.name ?? u.nameId ?? `#${u.id}`]));
  const thenUnits = new Map((more.before?.systems ?? []).map((u) => [u.id, u.name ?? u.nameId ?? `#${u.id}`]));
  // Each group counted, and the codes of the groups that have any — the owner sees which codes, not only how many.
  const cmpRows: [string, number, string][] = cmp
    ? [
        [t('scan.cmp.new'), cmp.new.length, listOf(cmp.new, nowUnits)],
        [t('scan.cmp.persistent'), cmp.persistent.length, listOf(cmp.persistent, nowUnits)],
        [t('scan.cmpMore.returned'), cmp.returned.length, listOf(cmp.returned, nowUnits)],
        [t('scan.cmp.status'), cmp.statusChanged.length, cmp.statusChanged.map((x) => `${(x.after.code ?? '').trim()} (${(x.before.status ?? '').trim()} → ${(x.after.status ?? '').trim()})`).join(', ')],
        [t('scan.cmp.gone'), cmp.noLongerDetected.length, listOf(cmp.noLongerDetected, thenUnits)],
        [t('scan.cmp.notTested'), cmp.notTested.length + cmp.unitsNotTested.length, listOf(cmp.notTested, thenUnits)],
        ...(cmp.firstRead.length ? ([[t('scan.cmpMore.firstRead'), cmp.firstRead.length, listOf(cmp.firstRead, nowUnits)]] as [string, number, string][]) : []),
      ]
    : [];
  const codeRow = (x: ScanDtc, extra?: string) => {
    const e = more.explains?.get(keyOf(x));
    return (
      <View key={`${x.id}-${x.code}`} style={row} wrap={false}>
        <Text style={{ width: 70, fontWeight: 'bold' }}>{x.code ?? ''}</Text>
        <View style={{ flex: 1 }}>
          <Text>{(x.description ?? '').trim()}{extra ? ` ${extra}` : ''}</Text>
          {e ? (
            <Text style={{ color: grey, marginTop: 1 }}>
              {e.title}
              {e.meaning ? ` — ${e.meaning}` : ''} ({t(`scan.ai.sev.${e.severity}`)})
            </Text>
          ) : null}
        </View>
        <Text style={{ width: 110, color: grey }}>{statusWords(x.status)}</Text>
      </View>
    );
  };
  return renderDoc((fam) => (
    <Document title={`Diagnostic ${d.vin ?? d.vid}`} language={lang}>
      <Page size="A4" style={{ fontSize: 9, paddingTop: 34, paddingHorizontal: 34, paddingBottom: 40, fontFamily: fam }}>
        <GarageHeader s={settings} compact />
        <TitleBar en={t('scan.doc.title')} ar="تقرير فحص المركبة" />
        <Text style={{ fontSize: 13, fontWeight: 'bold', marginTop: 10, color: COLOR.head }}>{diagTitle(d)}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
          <Pair k={t('scan.doc.vin')} v={d.vin ?? d.vehicle?.vin} />
          <Pair k={t('scan.doc.date')} v={d.startedRaw} />
          <Pair k={t('scan.doc.make')} v={c.make} />
          <Pair k={t('scan.doc.model')} v={c.model} />
          <Pair k={t('scan.doc.year')} v={c.year.raw} />
          <Pair k={t('scan.doc.engine')} v={c.engine} />
          <Pair k={t('scan.doc.displacement')} v={c.displacement} />
          <Pair k={t('scan.doc.cylinders')} v={c.cylinders} />
          <Pair k={t('scan.doc.mileage')} v={mileText} />
          <Pair k={t('scan.doc.plate')} v={c.plate} />
          <Pair k={t('scan.doc.units')} v={String(d.systems.length)} />
          <Pair k={t('scan.doc.faults')} v={String(d.dtcs.length)} />
        </View>
        {d.vehicle?.path ? <Text style={{ fontSize: 7.5, color: '#666', marginTop: 4 }}>{d.vehicle.path}</Text> : null}

        {s ? (
          <View wrap={false} style={{ marginTop: 12, padding: 8, backgroundColor: '#f4f4f4' }}>
            <Text style={{ fontWeight: 'bold', fontSize: 10.5, color: COLOR.head }}>{t('scan.doc.summary')}</Text>
            <Text style={{ fontWeight: 'bold', marginTop: 4 }}>{s.headline}</Text>
            {s.picture ? <Text style={{ marginTop: 3 }}>{s.picture}</Text> : null}
            {s.next ? (
              <Text style={{ marginTop: 3 }}>
                <Text style={{ fontWeight: 'bold' }}>{t('scan.rep.next')}: </Text>
                {s.next}
              </Text>
            ) : null}
            <Small>{t('scan.doc.aiNote')}</Small>
          </View>
        ) : null}

        <Head>{t('scan.doc.comparison')}</Head>
        {cmp && more.before ? (
          <View>
            <Text>{t('scan.doc.vs', { when: whenOf(more.before) })}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>
              {cmpRows.map(([k, n]) => (
                <Text key={k} style={{ marginRight: 12, marginBottom: 2 }}>
                  {k}: <Text style={{ fontWeight: 'bold' }}>{n}</Text>
                </Text>
              ))}
            </View>
            {cmpRows
              .filter(([, n, list]) => n && list)
              .map(([k, , list]) => (
                <Text key={'l' + k} style={{ marginTop: 2 }}>
                  <Text style={{ color: grey }}>{k}: </Text>
                  {list}
                </Text>
              ))}
            {cmp.unitsNotTested.length ? <Small>{t('scan.doc.notTestedUnits', { units: cmp.unitsNotTested.map((u) => u.name ?? u.nameId ?? `#${u.id}`).join(', ') })}</Small> : null}
            {s?.dynamics ? (
              <Text style={{ marginTop: 3 }}>
                <Text style={{ fontWeight: 'bold' }}>{t('scan.rep.dynamics')}: </Text>
                {s.dynamics}
                {more.aiBefore && more.aiBefore.id !== more.before.id ? ` (${t('scan.doc.vs', { when: whenOf(more.aiBefore) })})` : ''}
              </Text>
            ) : null}
            <Small>{t('scan.cmpNote2')}</Small>
          </View>
        ) : (
          <Text>{d.vin ? t('scan.doc.firstScan') : t('scan.doc.noVin')}</Text>
        )}

        {s && s.causes.length ? (
          <View>
            <Head>{t('scan.rep.causes')}</Head>
            {s.causes.map((x, i) => (
              <View key={i} wrap={false} style={{ marginBottom: 3 }}>
                <Text>
                  <Text style={{ fontWeight: 'bold' }}>{x.title}</Text> — {t(`scan.rep.like.${x.likelihood}`)}
                  {x.codes.length ? ` · ${codes(x.codes)}` : ''}
                </Text>
                {x.why ? <Text style={{ color: grey }}>{x.why}</Text> : null}
              </View>
            ))}
          </View>
        ) : null}
        {s && s.links.length ? (
          <View>
            <Head>{t('scan.rep.links')}</Head>
            {s.links.map((x, i) => (
              <Text key={i} style={{ marginBottom: 2 }}>
                <Text style={{ fontWeight: 'bold' }}>{codes(x.codes)}</Text> — {x.how}
              </Text>
            ))}
          </View>
        ) : null}
        {s && (s.effects.length || s.separate.length) ? (
          <View>
            {s.effects.length ? <Head>{t('scan.rep.effects')}</Head> : null}
            {s.effects.map((x, i) => (
              <Text key={i} style={{ marginBottom: 2 }}>• {x.what}</Text>
            ))}
            {s.separate.length ? <Head>{t('scan.rep.separate')}</Head> : null}
            {s.separate.map((x, i) => (
              <Text key={i} style={{ marginBottom: 2 }}>
                • {x.title}
                {x.codes.length ? ` · ${codes(x.codes)}` : ''}
              </Text>
            ))}
          </View>
        ) : null}
        {s && s.checks.length ? (
          <View>
            <Head>{t('scan.doc.checks')}</Head>
            {s.checks.map((x, i) => (
              <View key={i} wrap={false} style={{ flexDirection: 'row', marginBottom: 3 }}>
                <Text style={{ width: 14, fontWeight: 'bold' }}>{i + 1}.</Text>
                <View style={{ flex: 1 }}>
                  <Text>
                    {x.what} <Text style={{ color: grey }}>({t(`scan.rep.area.${x.area}`)}{x.codes.length ? ` · ${codes(x.codes)}` : ''})</Text>
                  </Text>
                  {x.why ? <Text style={{ color: grey }}>{x.why}</Text> : null}
                </View>
              </View>
            ))}
          </View>
        ) : null}
        {s && s.parts.length ? (
          <View>
            <Head>{t('scan.doc.parts')}</Head>
            {s.parts.map((p, i) => {
              const pct = partPercent(p);
              return (
                <View key={i} wrap={false} style={{ ...row, flexDirection: 'column' }}>
                  <View style={{ flexDirection: 'row' }}>
                    <Text style={{ flex: 1, fontWeight: 'bold' }}>{p.name}</Text>
                    <Text style={{ width: 40, textAlign: 'right', fontWeight: 'bold' }}>{pct === null ? t('scan.rep.na') : `${pct} %`}</Text>
                  </View>
                  <Text style={{ color: grey }}>
                    {t(`scan.rep.status.${p.status}`)}
                    {p.codes.length ? ` · ${codes(p.codes)}` : ''}
                  </Text>
                  {p.why ? <Text>{p.why}</Text> : null}
                  {p.alternatives.length ? <Text style={{ color: grey }}>{t('scan.rep.alternatives')}: {p.alternatives.join('; ')}</Text> : null}
                  {p.checks.length ? <Text style={{ color: grey }}>{t('scan.rep.howCheck')}: {p.checks.join('; ')}</Text> : null}
                </View>
              );
            })}
            <Small>{t('scan.rep.hypothesis')}</Small>
          </View>
        ) : null}

        <Head>{more.explains?.size ? t('scan.doc.explained') : t('scan.doc.faults')}</Head>
        <View>
          {d.systems.map((sys) => {
            const list = bySystem.get(sys.id) ?? [];
            return (
              <View key={`${sys.id}`} style={{ marginBottom: 6 }}>
                <Text style={{ fontWeight: 'bold', fontSize: 9.5, backgroundColor: '#f0f0f0', padding: 3 }} wrap={false}>
                  {sys.name ?? sys.nameId ?? `#${sys.id}`} · {list.length ? t('scan.doc.codesN', { count: list.length }) : t('scan.doc.noCodes')}
                </Text>
                {list.map((x) => codeRow(x))}
              </View>
            );
          })}
          {unknown.length ? (
            <View style={{ marginBottom: 6 }}>
              <Text style={{ fontWeight: 'bold', fontSize: 9.5, backgroundColor: '#f0f0f0', padding: 3 }} wrap={false}>
                {t('scan.doc.unknownSystem')} · {unknown.length}
              </Text>
              {unknown.map((x) => codeRow(x, `(SystemID ${x.systemId})`))}
            </View>
          ) : null}
        </View>
        <Text style={{ fontSize: 7.5, color: '#666', marginTop: 8 }}>{t('scan.doc.footer', { by: d.scannerName ? ` (${d.scannerName})` : '' })}</Text>
      </Page>
    </Document>
  ));
}
