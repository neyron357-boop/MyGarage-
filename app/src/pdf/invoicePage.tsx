import { Text, View } from '@react-pdf/renderer';
import type { ReactNode } from 'react';
import { formatDate } from '../domain/dates';
import { carShown, invoiceTitle, type InvoicePageView } from '../domain/invoicePage';
import { formatPhone } from '../domain/phone';
import type { Vehicle } from '../domain/types';
import { AR_LABEL, BiLine, BlockLabel, Codes, COLOR, GarageFooter, GarageHeader, ItemsTable, PaidStamp, Sheet, TitleBar, Totals, useAir } from './garage';

/*
 * A tax invoice (and a credit note) as the garage's own: seller with TRN, the invoice number (it is the job's, v0.42.3), the customer
 * with the car, lines with price excl. VAT, their part of the discount and VAT, totals incl. VAT (Subtotal − Discount = Total),
 * barcodes and a QR code with the invoice summary. Always in English with Arabic labels (UAE tax invoice). What it says —
 * domain/invoicePage.ts; its own file since v1.112: drawn in the manager's app (pdf/documents.tsx) and in the owner's.
 */

export function SellerBlock({ s, lines }: { s: { name: string; phone?: string; email?: string; trn?: string }; lines: ReactNode }) {
  const air = useAir();
  return (
    <View style={{ width: 290, paddingLeft: 3.7 }}>
      <BlockLabel en="SELLER" ar={AR_LABEL.seller} />
      <Text style={{ fontSize: 12, marginBottom: air.name }}>{s.name}</Text>
      {s.phone ? <BiLine en="Telephone" ar={AR_LABEL.telephone} value={formatPhone(s.phone)} /> : null}
      {s.email ? <BiLine en="Email" ar={AR_LABEL.email} value={s.email} /> : null}
      {s.trn?.trim() ? <BiLine en="Tax ID" ar={AR_LABEL.taxId} value={`(TRN): ${s.trn}`} colon={false} /> : null}
      {lines}
    </View>
  );
}

/** "BILL TO" / "QUOTATION TO": the customer and the car (as the document has it — `shown`), right-aligned. */
export function CustomerBlock({ en, ar, party, vehicle, shown }: { en: string; ar: string; party: { name: string; phone?: string; email?: string; trn?: string; address?: string }; vehicle?: Vehicle; shown?: { name: string; plate: string; vin?: string } }) {
  const as = shown ?? (vehicle ? carShown(vehicle) : { name: '', plate: '' });
  const car = as.name;
  const plate = as.plate;
  const gap = useAir().line - 0.3;
  return (
    <View style={{ width: 236, alignItems: 'flex-end', paddingRight: 3.7 }}>
      <BlockLabel en={en} ar={ar} right />
      <Text style={{ fontSize: 12, textAlign: 'right', marginBottom: gap }}>{party.name || '—'}</Text>
      {party.phone ? <Text style={{ fontSize: 9.8, marginBottom: gap }}>{formatPhone(party.phone)}</Text> : null}
      {party.email ? <Text style={{ fontSize: 9.8, marginBottom: gap }}>{party.email}</Text> : null}
      {party.trn ? <BiLine right en="Tax ID" ar={AR_LABEL.taxId} value={`(TRN): ${party.trn}`} colon={false} /> : null}
      {party.address ? <Text style={{ fontSize: 9, textAlign: 'right', marginBottom: gap }}>{party.address}</Text> : null}
      {car ? <Text style={{ fontSize: 9, marginTop: gap, marginBottom: gap }}>{car}</Text> : null}
      {plate ? <BiLine right en="PLATE" ar={AR_LABEL.plate} value={plate} /> : null}
      {as.vin ? <BiLine right en="VIN / Chassis Num  (VIN)" ar={AR_LABEL.vin} value={as.vin} /> : null}
    </View>
  );
}

/** The seller's and the customer's blocks side by side under the title bar. */
export function PartyBlocks({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: useAir().blocks }}>{children}</View>;
}

/** (its one-sheet page, as `render` tells it apart) */
InvoicePage.sheet = ({ v }: { v: Pick<InvoicePageView, 'number' | 'dateText'> }) => `i:${v.number}:${v.dateText}`;
export function InvoicePage({ fam, v }: { fam: string; v: InvoicePageView }) {
  const title = invoiceTitle(v.seller, v.credit);
  return (
    <Sheet id={InvoicePage.sheet({ v })} fam={fam} label={`${v.credit ? 'Credit note' : 'Invoice'} ${v.number}`} lines={v.rows.length}>
      <GarageHeader s={v.head} />
      <TitleBar
        en={title.toUpperCase()}
        ar={AR_LABEL[v.seller.trn?.trim() ? (v.credit ? 'creditNote' : 'taxInvoice') : v.credit ? 'plainCreditNote' : 'plainInvoice']}
      />
      <PartyBlocks>
        <SellerBlock
          s={v.seller}
          lines={
            <>
              <BiLine en={v.numberLabel.en} ar={v.numberLabel.ar} value={v.number} />
              {v.reference ? <BiLine en="Reference" ar={AR_LABEL.reference} value={v.reference} /> : null}
              <BiLine en="Date" ar={AR_LABEL.date} value={v.dateText} />
            </>
          }
        />
        <CustomerBlock en="BILL TO" ar={AR_LABEL.billTo} party={v.buyer} shown={v.car} />
      </PartyBlocks>
      {/* v1.58.5: the totals, the codes and the footer stay with the last lines — never alone on a sheet. */}
      <ItemsTable rows={v.rows}>
        <Totals
          qty={v.qty}
          discount={v.discount}
          discountLabel={v.discountLabel}
          vat={v.vat}
          vatRateBp={v.vatRateBp}
          total={v.total}
          paid={v.paidFils}
          notes={
            <>
              {v.paidAt ? <PaidStamp on={formatDate(v.paidAt)} /> : null}
              {v.paymentMethod ? <BiLine en="Payment method" ar={AR_LABEL.paymentMethod} value={v.paymentMethod} color={COLOR.head} /> : null}
              {v.bankDetails ? <Text style={{ fontSize: 8, color: COLOR.head, marginTop: 2 }}>{v.bankDetails}</Text> : null}
            </>
          }
        />
        {/* Only the invoice's own number (v0.42.3, the user: «только инвойс номер в инвойсе, убери job номер»). */}
        {v.codes ? <Codes invoiceNo={v.codes.invoiceNo} qrText={v.codes.qrText} /> : null}
        <GarageFooter s={v.head} />
      </ItemsTable>
    </Sheet>
  );
}
