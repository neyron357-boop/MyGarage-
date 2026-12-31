import { ActionIcon, Button, Modal, Stack, TextInput, ThemeIcon } from '@mantine/core';
import { IconCameraPlus, IconCheck, IconFileText, IconFileTypePdf, IconFolder, IconPaperclip, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DOC_KINDS, docState, type DocState } from '../../domain/clientDocs';
import { dayShort, dubaiDate, formatDate } from '../../domain/dates';
import { NBSP } from '../../domain/nbsp';
import { hasPlate } from '../../domain/plates';
import type { ClientDoc, ClientDocKind, Customer, Media, Order, Vehicle } from '../../domain/types';
import { db } from '../../db/db';
import { docById, docsOf, keepDoc, kindForJob, removeDoc, restoreDoc, undoKeepDoc, type DocRow } from '../../services/clientDocs';
import { openPdf, viewPdf } from '../../services/documents';
import { mediaBlob } from '../../services/media';
import { FormRow, List, ListRow, MediaImage, PlateText, Section, undoToast } from '../../ui/components';
import { AheadPill } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { useAction, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { usePhotoPick } from '../../ui/photoPick';
import { PhotoStrip, type StripPhoto } from '../../ui/PhotoStrip';

/*
 * A customer's documents (v1.101, the owner's note №99: «добавить тут модуль документы клиента для хранения, чтобы потом можно было
 * легко найти, разные документы, например делаем за клиента пассинг или страховку и т.д.»). One sheet for a document — what it is
 * (Пассинг · Страховка · Mulkiya · Emirates ID · Права · Другое), its photos (a tap — the camera, a hold — the phone's photos; each a
 * scan, printed) and PDFs, its words, until when, its car. A list of a customer's and a car's — from the job's tile, the customer's
 * page, the car's page; a chat's file kept with its customer (WhatsApp → «В документы клиента»). Everything with «Отменить».
 */

/** Which document: one kept (`id`), or a new one — whose, for which car and job, what kind, the files it comes with. */
export interface DocTarget {
  id?: string;
  customerId?: string;
  vehicleId?: string;
  orderId?: string;
  kind?: ClientDocKind;
  files?: File[];
}

/** A document's words: its kind, its state and day. */
export function useDocWords() {
  const { t } = useTranslation();
  return {
    kind: (k: ClientDocKind) => t(`docs.kind.${k}`),
    /** Until when — green while it holds, orange its last month, grey once over; none — no day said. */
    state: (d: Pick<ClientDoc, 'until'>, today = dubaiDate()): { state: DocState; text: string } => {
      const state = docState(d, today);
      const date = d.until ? formatDate(d.until) : '';
      return { state, text: state === 'none' ? '' : state === 'over' ? t('docs.over', { date }) : t('docs.untilShort', { date }) };
    },
  };
}

/** A document's first look: its first photo, else the PDF's sign. */
function DocThumb({ files, size = 44 }: { files: Media[]; size?: number }) {
  const photo = files.find((m) => m.kind === 'photo');
  if (photo)
    return (
      <span className="doc-pic">
        <MediaImage id={photo.id} h={size} w={size} radius="md" />
      </span>
    );
  return (
    <ThemeIcon variant="light" color={files.length ? 'red' : 'gray'} size={size} radius="md">
      {files.length ? <IconFileTypePdf size={22} /> : <IconFileText size={22} />}
    </ThemeIcon>
  );
}

/** A document's row: its look, its words (or its kind), its car and customer, until when. */
export function DocRowView({ r, onOpen, whose = true }: { r: DocRow; onOpen: () => void; /** its car and customer said (a list of many customers') */ whose?: boolean }) {
  const { t } = useTranslation();
  const words = useDocWords();
  const said = words.state(r.d);
  const added = dayShort(r.d.createdAt.slice(0, 10));
  const sub = [
    r.d.title ? words.kind(r.d.kind) : '',
    whose ? [r.vehicle ? [r.vehicle.make, r.vehicle.model].filter(Boolean).join(' ') : '', r.customer?.companyName || r.customer?.name || ''].filter(Boolean).join(`${NBSP}· `) : r.vehicle ? [r.vehicle.make, r.vehicle.model].filter(Boolean).join(' ') : '',
    r.order ? t('docs.job', { n: r.order.number }) : '',
    added.word ? t(`common.${added.word}`) : added.text,
  ].filter(Boolean);
  return (
    <ListRow
      onClick={onOpen}
      left={<DocThumb files={r.files} />}
      title={r.d.title || words.kind(r.d.kind)}
      titleClamp={2}
      subtitle={
        <span className="doc-row-sub" data-doc-row={r.d.id}>
          {r.vehicle && hasPlate(r.vehicle.plate) && <PlateText plate={r.vehicle.plate} size="xs" />}
          <span>{sub.join(`${NBSP}· `)}</span>
        </span>
      }
      right={
        said.text ? (
          <span className="doc-state" data-state={said.state} data-doc-state={said.state}>
            {said.text}
          </span>
        ) : undefined
      }
    />
  );
}

/* ---------- One document ---------- */

export function ClientDocSheet({ target, onClose }: { target: DocTarget | null | undefined; onClose: () => void }) {
  return <SheetFor value={target}>{(v, opened) => <DocSheet target={v} opened={opened} onClose={onClose} />}</SheetFor>;
}

/** A file in the sheet: kept (`media`) or picked and not saved yet (`file`). */
interface SheetFile {
  id: string;
  file?: File;
  media?: Media;
  src?: string;
}
const isPdf = (f: SheetFile) => (f.media ? f.media.kind === 'pdf' : f.file?.type === 'application/pdf' || /\.pdf$/i.test(f.file?.name ?? ''));
const fileName = (f: SheetFile) => f.media?.name || f.file?.name || 'document.pdf';

function DocSheet({ target, opened, onClose }: { target: DocTarget; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const { run, busy } = useAction({ exclusive: true });
  const words = useDocWords();
  // What it is about: the document itself, its customer, its cars (the customer's — one to choose), its job.
  const about = useScreenLiveQuery(async () => {
    const row = target.id ? await docById(target.id) : undefined;
    const customerId = row?.d.customerId ?? target.customerId;
    const vehicleId = row?.d.vehicleId ?? target.vehicleId;
    const orderId = row?.d.orderId ?? target.orderId;
    const [customer, car, order, kind] = await Promise.all([
      customerId ? db.customers.get(customerId) : undefined,
      vehicleId ? db.vehicles.get(vehicleId) : undefined,
      orderId ? db.orders.get(orderId) : undefined,
      !row && !target.kind && orderId ? kindForJob(orderId) : Promise.resolve(undefined),
    ]);
    const cars = customerId ? (await db.vehicles.where('customerId').equals(customerId).toArray()).filter((v) => !v.archivedAt) : [];
    if (car && !cars.some((v) => v.id === car.id)) cars.unshift(car);
    return { row, customer: customer as Customer | undefined, cars, order: order as Order | undefined, kind };
  }, [target.id, target.customerId, target.vehicleId, target.orderId]);

  const [kind, setKind] = useState<ClientDocKind>('other');
  const [title, setTitle] = useState('');
  const [until, setUntil] = useState<string | undefined>();
  const [carId, setCarId] = useState<string | undefined>();
  const [files, setFiles] = useState<SheetFile[]>([]);
  const [dropped, setDropped] = useState<string[]>([]);
  const loaded = useRef(false);
  const shown = useRef(files);
  shown.current = files;
  useEffect(() => {
    if (!opened) {
      loaded.current = false;
      return;
    }
    if (!about || loaded.current) return;
    loaded.current = true;
    const d = about.row?.d;
    setKind(d?.kind ?? target.kind ?? about.kind ?? 'other');
    setTitle(d?.title ?? '');
    setUntil(d?.until);
    // its car: the one said, else the customer's only one
    setCarId(d ? d.vehicleId : (target.vehicleId ?? (about.cars.length === 1 ? about.cars[0].id : undefined)));
    const brought = (target.files ?? []).map((file, i) => ({ id: `new:${Date.now()}:${i}:${file.size}`, file, ...(file.type.startsWith('image/') ? { src: URL.createObjectURL(file) } : {}) }));
    setFiles([...(about.row?.files ?? []).map((m) => ({ id: m.id, media: m })), ...brought]);
    setDropped([]);
  }, [opened, about, target]);
  useEffect(() => () => shown.current.forEach((f) => f.src && URL.revokeObjectURL(f.src)), []);

  const add = (picked: File[]) => {
    const fresh = picked.filter((f) => f.type.startsWith('image/') || f.type === 'application/pdf' || /\.pdf$/i.test(f.name)).map((file, i) => ({ id: `new:${Date.now()}:${i}:${file.size}`, file, ...(file.type.startsWith('image/') ? { src: URL.createObjectURL(file) } : {}) }));
    if (!fresh.length) return;
    haptic('light');
    setFiles((was) => [...was, ...fresh]);
  };
  const photoPick = usePhotoPick(add, { multiple: true });
  const fileInput = useRef<HTMLInputElement>(null);
  const take = (id: string) => {
    const it = files.find((x) => x.id === id);
    if (!it) return;
    if (it.src) URL.revokeObjectURL(it.src);
    if (it.media) setDropped((was) => [...was, it.media!.id]);
    setFiles((was) => was.filter((x) => x.id !== id));
  };
  const openFile = (f: SheetFile) => {
    const name = fileName(f);
    const pdf = f.file ? Promise.resolve({ blob: f.file as Blob, filename: name }) : mediaBlob(f.media!.id).then((blob) => (blob ? { blob, filename: name } : undefined));
    if (!viewPdf(pdf, name)) void pdf.then((p) => p && openPdf(p));
  };

  const photos = files.filter((f) => !isPdf(f));
  const pdfs = files.filter(isPdf);
  const strip: StripPhoto[] = photos.map((f) => ({ id: f.media?.id ?? f.id, src: f.src, removable: true, paper: 'sure' as const }));
  const customerId = about?.row?.d.customerId ?? target.customerId;
  const canSave = files.length > 0 || !!title.trim() || !!until;
  const save = () =>
    void run(async () => {
      const done = await keepDoc({
        id: about?.row?.d.id,
        customerId,
        vehicleId: carId,
        orderId: about?.row?.d.orderId ?? target.orderId,
        kind,
        title,
        until,
        add: files.flatMap((f) => (f.file ? [f.file] : [])),
        drop: dropped,
      });
      haptic('success');
      onClose();
      undoToast(t('docs.saved'), t('common.undo'), () => void run(() => undoKeepDoc(done)));
    });
  const remove = () =>
    about?.row &&
    void run(async () => {
      const id = about.row!.d.id;
      await removeDoc(id);
      haptic('light');
      onClose();
      undoToast(t('docs.removed'), t('common.undo'), () => void run(() => restoreDoc(id)));
    });
  const today = dubaiDate();
  const st = words.state({ until }, today);
  const shoot = () => {
    if (photoPick.consumeClick()) return;
    if (phone) photoPick.camera();
    else fileInput.current?.click();
  };
  return (
    <Modal opened={opened} onClose={onClose} title={t(about?.row ? 'docs.sheet' : 'docs.new')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="lg" data-doc-sheet>
        {/* Whose it is */}
        {(about?.customer || about?.cars.length) && (
          <div className="doc-about" data-doc-about>
            <span className="doc-about-icon" aria-hidden>
              <IconFolder size={20} stroke={1.9} />
            </span>
            <span className="doc-about-text">
              <span className="doc-about-name">{about?.customer ? about.customer.companyName || about.customer.name || t('customer.noName') : t('docs.noCustomer')}</span>
              {about?.order && <span className="dim">{t('docs.job', { n: about.order.number })}</span>}
            </span>
          </div>
        )}
        {/* What it is */}
        <div className="chip-row wrap" role="radiogroup" aria-label={t('docs.kindLabel')} data-doc-kinds>
          {DOC_KINDS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className="chip" data-active={kind === k} onClick={() => (haptic('selection'), setKind(k))} data-doc-kind={k}>
              {words.kind(k)}
            </button>
          ))}
        </div>
        {/* Its files: one large tile while there is none */}
        {files.length === 0 ? (
          <Stack gap="xs">
            <button type="button" className="doc-shoot tap" {...(phone ? photoPick.handlers : {})} onClick={shoot} data-doc-shoot>
              {phone ? <IconCameraPlus size={28} stroke={1.7} aria-hidden /> : <IconPaperclip size={28} stroke={1.7} aria-hidden />}
              <span className="doc-shoot-title">{t(phone ? 'docs.shoot' : 'docs.addFile')}</span>
              <span className="doc-shoot-sub">{t(phone ? 'docs.shootHint' : 'docs.fileHint')}</span>
            </button>
            {phone && (
              <Button variant="default" leftSection={<IconPaperclip size={16} />} onClick={() => fileInput.current?.click()} data-doc-file>
                {t('docs.file')}
              </Button>
            )}
          </Stack>
        ) : (
          <Stack gap="xs" data-doc-files={files.length}>
            {strip.length > 0 && <PhotoStrip photos={strip} onAdd={add} onRemove={(p) => take(photos.find((f) => (f.media?.id ?? f.id) === p.id)?.id ?? p.id)} name="doc" papers={title.trim() || words.kind(kind)} />}
            {pdfs.length > 0 && (
              <div className="ios-group">
                {pdfs.map((f) => (
                  <div key={f.id} className="ios-row doc-pdf-row">
                    <button type="button" className="doc-pdf-open" onClick={() => openFile(f)} data-doc-pdf>
                      <IconFileTypePdf size={22} stroke={1.8} className="doc-pdf-icon" aria-hidden />
                      <span className="doc-pdf-name">{fileName(f)}</span>
                    </button>
                    <ActionIcon variant="subtle" color="gray" radius="xl" size={36} aria-label={t('common.delete')} onClick={() => take(f.id)} data-doc-pdf-x>
                      <IconX size={16} />
                    </ActionIcon>
                  </div>
                ))}
              </div>
            )}
            <Button variant="subtle" leftSection={<IconPaperclip size={16} />} onClick={() => fileInput.current?.click()} data-doc-file>
              {t('docs.addFile')}
            </Button>
          </Stack>
        )}
        <div className="ios-group">
          <FormRow label={t('docs.name')}>
            <TextInput aria-label={t('docs.name')} placeholder={t('docs.namePh')} value={title} onChange={(e) => setTitle(e.currentTarget.value)} autoComplete="off" autoCapitalize="characters" data-doc-title />
          </FormRow>
          <FormRow label={t('docs.until')}>
            <span className="doc-until">
              <AheadPill value={until} onChange={setUntil} label={t('docs.untilWord')} placeholder={t('docs.untilPh')} state={st.state === 'over' ? 'past' : st.state === 'soon' ? 'soon' : until ? 'later' : undefined} />
              {until && (
                <ActionIcon variant="subtle" color="gray" radius="xl" size={32} aria-label={t('docs.untilClear')} onClick={() => setUntil(undefined)} data-doc-until-x>
                  <IconX size={15} />
                </ActionIcon>
              )}
            </span>
          </FormRow>
        </div>
        {/* Its car — the customer's, when they have more than one (or none said) */}
        {about && about.cars.length > 1 && (
          <div>
            <div className="group-title">{t('docs.car')}</div>
            <div className="chip-row wrap" data-doc-cars>
              {about.cars.map((v: Vehicle) => (
                <button key={v.id} type="button" className="chip doc-car-chip" data-active={carId === v.id} onClick={() => (haptic('selection'), setCarId(carId === v.id ? undefined : v.id))} data-doc-car={v.id}>
                  {hasPlate(v.plate) ? <PlateText plate={v.plate} size="xs" /> : [v.make, v.model].filter(Boolean).join(' ')}
                </button>
              ))}
            </div>
          </div>
        )}
        <Button size="lg" loading={busy} disabled={!canSave} onClick={save} leftSection={<IconCheck size={18} />} data-doc-save>
          {t('docs.save')}
        </Button>
        {about?.row && (
          <Button variant="subtle" color="red" leftSection={<IconTrash size={16} />} onClick={remove} data-doc-remove>
            {t('docs.remove')}
          </Button>
        )}
      </Stack>
      {photoPick.inputs}
      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,image/*"
        multiple
        hidden
        data-doc-input
        onChange={(e) => {
          const picked = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (picked.length) add(picked);
        }}
      />
    </Modal>
  );
}

/* ---------- A customer's and a car's documents ---------- */

/** Whose documents a list shows: a customer's (the car first), a car's; a job's new one is of its job. */
export interface DocsOf {
  customerId?: string;
  vehicleId?: string;
  orderId?: string;
}

/** The job's tile «Документы»: the customer's documents (this car's first), «＋ Документ» — a new one for this job. */
export function ClientDocsSheet({ of, onClose }: { of: DocsOf | null | undefined; onClose: () => void }) {
  return <SheetFor value={of}>{(v, opened) => <DocsListSheet of={v} opened={opened} onClose={onClose} />}</SheetFor>;
}

function DocsListSheet({ of, opened, onClose }: { of: DocsOf; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const rows = useScreenLiveQuery(() => docsOf(of), [of.customerId, of.vehicleId]);
  const [open, setOpen] = useState<DocTarget | null>(null);
  return (
    <Modal opened={opened} onClose={onClose} title={t('docs.short')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" data-docs-sheet>
        <Button size="md" variant="light" leftSection={<IconPlus size={18} />} onClick={() => setOpen({ ...of })} data-doc-add>
          {t('docs.add')}
        </Button>
        {rows && rows.length > 0 && (
          <List>
            {rows.map((r) => (
              <DocRowView key={r.d.id} r={r} whose={false} onOpen={() => setOpen({ id: r.d.id })} />
            ))}
          </List>
        )}
        {rows && !rows.length && <div className="doc-none">{t('docs.noneHere')}</div>}
      </Stack>
      <ClientDocSheet target={open} onClose={() => setOpen(null)} />
    </Modal>
  );
}

/** The customer's page and the car's: «Документы» — its rows, «＋ Документ». */
export function DocsBlock({ customerId, vehicleId, ifAny }: { customerId?: string; vehicleId?: string; /** v1.149: not there while there is none (a phone's customer card — «Добавить» is under its pencil). */ ifAny?: boolean }) {
  const { t } = useTranslation();
  const rows = useScreenLiveQuery(() => (customerId || vehicleId ? docsOf(vehicleId ? { vehicleId } : { customerId }) : Promise.resolve([] as DocRow[])), [customerId, vehicleId]);
  const [open, setOpen] = useState<DocTarget | null>(null);
  if (!rows) return null;
  // a car's page: its own documents (the customer's others — their other cars', an Emirates ID — are on the customer's page)
  const shown = vehicleId ? rows.filter((r) => r.d.vehicleId === vehicleId) : rows;
  if (ifAny && !shown.length && !open) return null;
  return (
    <Section
      title={shown.length ? `${t('docs.short')} · ${shown.length}` : t('docs.short')}
      action={
        <Button size="compact-sm" variant="subtle" leftSection={<IconPlus size={14} />} onClick={() => setOpen({ customerId, vehicleId })} data-doc-add>
          {t('docs.add')}
        </Button>
      }
    >
      {/* the card right under the title (not inside a wrapper): the title then stands on the card's words, as «Машины» does */}
      {shown.length > 0 ? (
        <div className="list" data-docs-block={shown.length}>
          {shown.map((r) => (
            <DocRowView key={r.d.id} r={r} whose={!vehicleId} onOpen={() => setOpen({ id: r.d.id })} />
          ))}
        </div>
      ) : (
        <div className="doc-none" data-docs-block={0}>
          {t('docs.noneHere')}
        </div>
      )}
      <ClientDocSheet target={open} onClose={() => setOpen(null)} />
    </Section>
  );
}
