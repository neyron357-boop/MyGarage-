import { Document, Image, Page, Text, View } from '@react-pdf/renderer';
import { dubaiDate, formatDate } from '../domain/dates';
import { positionName, roleFor, type PayRow } from '../domain/payroll';
import type { PayMethod, SalaryPayment } from '../domain/types';
import { mediaDataUrl } from '../services/media';
import type { StaffView } from '../services/payroll';
import { getSettings } from '../services/settings';
import { renderDoc } from './documents';
import { aed, Ar, AR_LABEL, BiLine, COLOR, GarageFooter, GarageHeader, TitleBar } from './garage';

/*
 * An employee's payslip for a month (v1.25, the owner: «доскональный качественный учёт зарплат, авансов… подпись
 * сотрудника»): what was owed (the salary, what earlier months left, bonuses, deductions), what was given — each payment
 * with its day, way and the signature of the one who got it — and what is still to pay; lines to sign under it. In English
 * with Arabic labels, as the garage's documents are; the figures — domain/payroll.ts.
 */

const AR = {
  payslip: 'قسيمة الراتب',
  employee: 'الموظف',
  position: 'الوظيفة',
  month: 'الشهر',
  salary: 'الراتب الأساسي',
  carried: 'رصيد سابق',
  ahead: 'مدفوع مسبقاً',
  bonus: 'المكافآت',
  deduction: 'الخصومات',
  due: 'إجمالي المستحق',
  paid: 'المدفوع',
  left: 'المتبقي للدفع',
  payments: 'المدفوعات',
  employeeSign: 'توقيع الموظف',
  managerSign: 'توقيع المدير',
};

const KIND: Record<SalaryPayment['kind'], string> = {
  advance: 'Advance',
  salary: 'Salary',
  bonus: 'Bonus',
  deduction: 'Deduction',
};
const METHOD: Record<PayMethod, string> = {
  cash: 'Cash',
  card: 'Card',
  transfer: 'Bank transfer',
  cheque: 'Cheque',
  outside: 'Paid by the owner',
};
const monthText = (month: string) =>
  new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}-15T00:00:00Z`));
const num = (fils: number) => aed(fils).replace(/^(-?)AED\s/, '$1');

const cell = { fontSize: 8.4 } as const;

function Row({ en, ar, fils, bold, color }: { en: string; ar: string; fils: number; bold?: boolean; color?: string }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        paddingVertical: 3.5,
        borderBottomWidth: 0.6,
        borderColor: COLOR.rowRule,
      }}
      wrap={false}
    >
      <BiLine en={en} ar={ar} bold={bold} colon={false} mb={0} size={bold ? 10 : 9} />
      <Text
        style={{
          fontSize: bold ? 11 : 9.4,
          fontWeight: bold ? 'bold' : 'normal',
          color,
        }}
      >
        {aed(fils)}
      </Text>
    </View>
  );
}

export async function renderPayslip(view: StaffView): Promise<Blob> {
  const settings = await getSettings();
  const { employee: e, month: m } = view;
  const role = positionName(roleFor(e, m.month), view.positions, 'en');
  const sigs = new Map<string, string>();
  for (const r of m.rows) {
    if (!r.signatureMediaId) continue;
    const url = await mediaDataUrl(r.signatureMediaId, false);
    if (url) sigs.set(r.id, url);
  }
  const cols = [
    { label: 'Date', w: 62 },
    { label: 'Type', w: 62 },
    { label: 'Method', w: 80 },
    { label: 'Note' },
    { label: 'Amount', w: 70, right: true },
    { label: 'Signature', w: 92, right: true },
  ];
  const row = (r: PayRow) => (
    <View
      key={r.id}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 30,
        paddingHorizontal: 3,
        borderBottomWidth: 0.6,
        borderColor: COLOR.rowRule,
      }}
      wrap={false}
    >
      <Text style={[cell, { width: 62, paddingHorizontal: 2 }]}>{formatDate(r.day)}</Text>
      <Text style={[cell, { width: 62, paddingHorizontal: 2 }]}>{KIND[r.kind]}</Text>
      <Text style={[cell, { width: 80, paddingHorizontal: 2 }]}>{r.kind === 'deduction' ? '—' : METHOD[r.method]}</Text>
      <Text style={[cell, { flex: 1, paddingHorizontal: 2 }]}>{r.note ?? ''}</Text>
      <Text
        style={[
          cell,
          {
            width: 70,
            paddingHorizontal: 2,
            textAlign: 'right',
            color: r.kind === 'deduction' ? COLOR.paid : undefined,
          },
        ]}
      >
        {num(r.kind === 'deduction' ? -r.amountFils : r.amountFils)}
      </Text>
      <View style={{ width: 92, alignItems: 'flex-end', paddingHorizontal: 2 }}>
        {sigs.has(r.id) ? (
          <Image src={sigs.get(r.id)!} style={{ width: 84, height: 26, objectFit: 'contain' }} />
        ) : (
          <Text style={[cell, { color: COLOR.label }]}>{r.kind === 'deduction' ? '' : 'not signed'}</Text>
        )}
      </View>
    </View>
  );
  const left = m.leftFils;
  return renderDoc((fam) => (
    <Document title={`Payslip - ${e.name} - ${m.month}`}>
      <Page
        size="A4"
        style={{
          fontSize: 9,
          paddingTop: 36,
          paddingHorizontal: 34.5,
          paddingBottom: 46,
          color: '#000',
          fontFamily: fam,
        }}
      >
        <GarageHeader s={settings} compact />
        <TitleBar en="PAYSLIP" ar={AR.payslip} />
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            marginTop: 10,
            marginBottom: 8,
          }}
        >
          <View>
            <BiLine en="Employee" ar={AR.employee} value={e.name} bold />
            {role ? <BiLine en="Position" ar={AR.position} value={role} /> : null}
          </View>
          <View>
            <BiLine en="Month" ar={AR.month} value={monthText(m.month)} right />
            <BiLine en="Date" ar={AR_LABEL.date} value={formatDate(dubaiDate())} right />
          </View>
        </View>
        <View style={{ marginTop: 4 }}>
          <Row en="Basic salary" ar={AR.salary} fils={m.salaryFils} />
          {m.carryFils > 0 && <Row en="Brought forward" ar={AR.carried} fils={m.carryFils} />}
          {m.carryFils < 0 && <Row en="Paid ahead before" ar={AR.ahead} fils={m.carryFils} />}
          {m.bonusFils > 0 && <Row en="Bonuses" ar={AR.bonus} fils={m.bonusFils} />}
          {m.deductionFils > 0 && <Row en="Deductions" ar={AR.deduction} fils={-m.deductionFils} color={COLOR.paid} />}
          <Row en="Total due" ar={AR.due} fils={m.carryFils + m.dueFils} bold />
          <Row en="Paid" ar={AR.paid} fils={m.paidFils} />
          <Row en={left < 0 ? 'Paid ahead' : 'Balance to pay'} ar={left < 0 ? AR.ahead : AR.left} fils={Math.abs(left)} bold color={left > 0 ? COLOR.paid : undefined} />
        </View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'baseline',
            marginTop: 16,
            marginBottom: 4,
          }}
          wrap={false}
          minPresenceAhead={40}
        >
          <Text style={{ fontSize: 10, fontWeight: 'bold' }}>Payments </Text>
          <Ar size={10} bold>
            {AR.payments}
          </Ar>
        </View>
        <View
          style={{
            flexDirection: 'row',
            backgroundColor: COLOR.head,
            color: '#fff',
            paddingVertical: 4,
            paddingHorizontal: 3,
          }}
          fixed
        >
          {cols.map((c) => (
            <Text
              key={c.label}
              style={[
                cell,
                {
                  fontWeight: 'bold',
                  textAlign: c.right ? 'right' : 'left',
                  ...(c.w ? { width: c.w } : { flex: 1 }),
                  paddingHorizontal: 2,
                },
              ]}
            >
              {c.label}
            </Text>
          ))}
        </View>
        {m.rows.length ? m.rows.map(row) : <Text style={[cell, { paddingVertical: 8, color: COLOR.label }]}>No payments this month.</Text>}
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            marginTop: 46,
          }}
          wrap={false}
        >
          {[
            { en: 'Employee’s signature', ar: AR.employeeSign, who: e.name },
            {
              en: 'Manager’s signature',
              ar: AR.managerSign,
              who: settings.name,
            },
          ].map((s) => (
            <View key={s.en} style={{ width: 210 }}>
              <View
                style={{
                  borderTopWidth: 0.75,
                  borderColor: COLOR.rule,
                  paddingTop: 3,
                }}
              >
                <BiLine en={s.en} ar={s.ar} colon={false} size={8.4} />
                <Text style={{ fontSize: 8, color: COLOR.label }}>{s.who}</Text>
              </View>
            </View>
          ))}
        </View>
        <GarageFooter s={settings} />
      </Page>
    </Document>
  ));
}
