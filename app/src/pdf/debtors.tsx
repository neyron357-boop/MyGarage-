import { Document, Page, Text, View } from '@react-pdf/renderer';
import { dubaiDate, formatDate } from '../domain/dates';
import type { DebtorSheet } from '../domain/debtorList';
import { formatPhone } from '../domain/phone';
import type { Settings } from '../domain/types';
import { renderDoc } from './documents';
import { aed, Ar, AR_LABEL, BiLine, COLOR, GarageHeader, TitleBar } from './garage';

/*
 * «Нам должны» on one sheet (v1.88, the owner's note #76: «PDF со списками должников — кто, какая машина и сумма, коротко (не
 * инвойсы). И также не для клиентов компаний»): the private customers who owe, a line a car — the customer and the number, the
 * car and its plate, since when, how much — and the total. In English with Arabic labels, as the garage's documents are; the lines
 * — domain/debtorList.ts.
 */

const AR = {
  debtors: 'قائمة المدينين',
  customers: 'العملاء',
  total: 'الإجمالي',
};

const COLS = [
  { label: '#', w: 20 },
  { label: 'Customer', w: 150 },
  { label: 'Car' },
  { label: 'Since', w: 62 },
  { label: 'Amount', w: 82, right: true },
];

const cell = { fontSize: 8.6, paddingHorizontal: 3 } as const;

export async function renderDebtors(sheet: DebtorSheet, settings: Settings): Promise<Blob> {
  let n = 0;
  return renderDoc((fam) => (
    <Document title={`Debtors - ${formatDate(dubaiDate())}`}>
      <Page size="A4" style={{ fontSize: 9, paddingTop: 36, paddingHorizontal: 34.5, paddingBottom: 46, color: '#000', fontFamily: fam }}>
        <GarageHeader s={settings} compact />
        <TitleBar en="DEBTORS" ar={AR.debtors} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, marginBottom: 8 }}>
          <BiLine en="Private customers" ar={AR.customers} value={String(sheet.people)} bold />
          <BiLine en="Date" ar={AR_LABEL.date} value={formatDate(dubaiDate())} right />
        </View>
        <View style={{ flexDirection: 'row', backgroundColor: COLOR.bar, paddingVertical: 4 }} fixed>
          {COLS.map((c) => (
            <Text key={c.label} style={[cell, { fontWeight: 'bold', width: c.w, flex: c.w ? undefined : 1, textAlign: c.right ? 'right' : 'left' }]}>
              {c.label}
            </Text>
          ))}
        </View>
        {sheet.lines.map((l, i) => {
          if (l.first) n++;
          return (
            <View
              key={i}
              style={{ flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 4, borderTopWidth: l.first && i > 0 ? 0.8 : 0, borderBottomWidth: 0.6, borderColor: l.first && i > 0 ? COLOR.boxRule : COLOR.rowRule }}
              wrap={false}
            >
              <Text style={[cell, { width: 20, color: COLOR.label }]}>{l.first ? String(n) : ''}</Text>
              <View style={{ width: 150, paddingHorizontal: 3 }}>
                {l.first ? (
                  <>
                    <Text style={{ fontSize: 8.8, fontWeight: 'bold' }}>{l.who || 'Customer without a name'}</Text>
                    {l.phone ? <Text style={{ fontSize: 7.8, color: COLOR.label, marginTop: 1 }}>{formatPhone(l.phone)}</Text> : null}
                  </>
                ) : null}
              </View>
              <View style={{ flex: 1, paddingHorizontal: 3 }}>
                <Text style={{ fontSize: 8.6 }}>{l.car || l.plate || '—'}</Text>
                {l.car && l.plate ? <Text style={{ fontSize: 7.8, color: COLOR.label, marginTop: 1 }}>{l.plate}</Text> : null}
              </View>
              <Text style={[cell, { width: 62, color: COLOR.label }]}>{l.since ? formatDate(l.since) : ''}</Text>
              <Text style={[cell, { width: 82, textAlign: 'right' }]}>{aed(l.fils)}</Text>
            </View>
          );
        })}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 10, paddingTop: 5, borderTopWidth: 1, borderColor: COLOR.rule }} wrap={false}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
            <Text style={{ fontSize: 10.5, fontWeight: 'bold' }}>Total due </Text>
            <Ar size={10.5} bold>
              {AR.total}
            </Ar>
          </View>
          <Text style={{ fontSize: 11.5, fontWeight: 'bold', color: COLOR.paid }}>{aed(sheet.totalFils)}</Text>
        </View>
        <Text style={{ position: 'absolute', bottom: 22, left: 34.5, right: 34.5, fontSize: 7, color: COLOR.footer, textAlign: 'right' }} render={({ pageNumber, totalPages }) => (totalPages > 1 ? `${pageNumber} / ${totalPages}` : '')} fixed />
      </Page>
    </Document>
  ));
}
