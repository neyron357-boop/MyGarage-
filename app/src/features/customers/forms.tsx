import { Box, Button, Group, Modal, SegmentedControl, Select, SimpleGrid, Stack, Text, Textarea, TextInput, UnstyledButton } from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import { formatPhone, phoneNear } from '../../domain/phone';
import { nameNear } from '../../domain/sameName';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Customer, Plate, Vehicle, VehicleType } from '../../domain/types';
import { VEHICLE_TYPES, vehicleTypeOf } from '../../domain/vehicleType';
import { createCustomer, createVehicle, findVehicleByPlate, otherJobsCount, suggestCustomers, updateCustomer, updateVehicle, type CustomerInput, type VehicleInput } from '../../services/customers';
import { setJobCustomer } from '../../services/orders';
import { FormRow, PersonAvatar, PlateText, undoToast } from '../../ui/components';
import { formatPlate, hasPlate, normalizePlate, plateSearchKey } from '../../domain/plates';
import { jobCarFacts, setJobNewVehicle, setJobVehicle, undoJobVehicle, type CarUndo } from '../../services/jobCar';
import { useNavigate } from 'react-router-dom';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { PlateInput } from '../../ui/PlateInput';
import { useAction, useScreenLiveQuery } from '../../ui/hooks';
import { useKeyboardOnOpen } from '../../ui/keyboard';

export const EMPTY_CUSTOMER: CustomerInput = {
  name: '',
  phone: '',
  preferredChannel: 'whatsapp',
  // Documents for customers are in English unless the customer asks for Russian.
  docLanguage: 'en',
  type: 'individual',
};

export const EMPTY_VEHICLE: VehicleInput = { plate: { emirate: 'DXB', code: '', number: '' }, make: '', model: '' };

function Label({ children }: { children: ReactNode }) {
  return (
    <Text size="sm" fw={500} mb={6}>
      {children}
    </Text>
  );
}

function More({ label, children, open: initial = false }: { label: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <Box>
      <UnstyledButton onClick={() => setOpen((o) => !o)} py={4}>
        <Group gap={6}>
          <Text size="sm" fw={600} c="cobalt.6">
            {label}
          </Text>
          <IconChevronDown size={16} color="var(--mantine-color-cobalt-6)" style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 150ms' }} />
        </Group>
      </UnstyledButton>
      <Fold open={open}>
        <Box pt="sm">{children}</Box>
      </Fold>
    </Box>
  );
}

/**
 * Everything of a customer but the name and the number (v0.81: under «Ещё» in their card — the documents' language, the
 * channel, a WhatsApp of its own, the company, TRN, the source, notes).
 */
export function CustomerMore({ value, onChange }: { value: CustomerInput; onChange: (v: CustomerInput) => void }) {
  const { t } = useTranslation();
  const set = <K extends keyof CustomerInput>(k: K, v: CustomerInput[K]) => onChange({ ...value, [k]: v });
  return (
    <Stack gap="md">
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <div>
          <Label>{t('customer.docLanguage')}</Label>
          <SegmentedControl
            fullWidth
            value={value.docLanguage}
            onChange={(v) => set('docLanguage', v as CustomerInput['docLanguage'])}
            data={[
              { value: 'ru', label: 'Русский' },
              { value: 'en', label: 'English' },
            ]}
          />
        </div>
        <div>
          <Label>{t('customer.channel')}</Label>
          <SegmentedControl
            fullWidth
            value={value.preferredChannel}
            onChange={(v) => set('preferredChannel', v as CustomerInput['preferredChannel'])}
            data={[
              { value: 'whatsapp', label: 'WhatsApp' },
              { value: 'telegram', label: 'Telegram' },
              { value: 'call', label: t('customer.call') },
            ]}
          />
        </div>
      </SimpleGrid>
      <CustomerExtra value={value} onChange={onChange} />
    </Stack>
  );
}

function CustomerExtra({ value, onChange }: { value: CustomerInput; onChange: (v: CustomerInput) => void }) {
  const { t } = useTranslation();
  const set = <K extends keyof CustomerInput>(k: K, v: CustomerInput[K]) => onChange({ ...value, [k]: v });
  return (
    <Stack gap="sm">
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <TextInput label={t('customer.whatsapp')} description={t('customer.whatsappHint')} type="tel" value={value.whatsapp ?? ''} onChange={(e) => set('whatsapp', e.currentTarget.value)} />
        <TextInput label={t('customer.telegram')} value={value.telegram ?? ''} onChange={(e) => set('telegram', e.currentTarget.value)} />
      </SimpleGrid>
      <div>
        <Label>{t('customer.type')}</Label>
        <SegmentedControl
          fullWidth
          value={value.type}
          onChange={(v) => set('type', v as CustomerInput['type'])}
          data={[
            { value: 'individual', label: t('customer.individual') },
            { value: 'company', label: t('customer.company') },
          ]}
        />
      </div>
      {/* v1.52 (the owner 05/12: «компании — без согласия, частные — устно»): asked before the work or not — a company is not
          unless set (domain/jobStatus.ts `consentOf`). Not asked: priced lines are in work at once, no quote step. */}
      <div data-consent>
        <Label>{t('status.consent')}</Label>
        <SegmentedControl
          fullWidth
          value={value.consent ?? (value.type === 'company' ? 'none' : 'ask')}
          onChange={(v) => set('consent', v as 'ask' | 'none')}
          data={[
            { value: 'ask', label: t('status.consentAsk') },
            { value: 'none', label: t('status.consentNone') },
          ]}
        />
      </div>
      {/* v1.53 (the owner 05/12: «долг компании — месяцем, срок компании», «до 15-го»): how they pay — at once, or on account by
          a day of the next month (a company on account by the 15th unless set — domain/debts.ts `billingOf`). */}
      <div data-billing>
        <Label>{t('status.billing')}</Label>
        <SegmentedControl
          fullWidth
          value={value.billing ?? (value.type === 'company' ? 'month' : 'now')}
          onChange={(v) => set('billing', v as 'now' | 'month')}
          data={[
            { value: 'now', label: t('status.billingNow') },
            { value: 'month', label: t('status.billingMonth') },
          ]}
        />
        {(value.billing ?? (value.type === 'company' ? 'month' : 'now')) === 'month' && (
          <div className="chip-row wrap" role="radiogroup" aria-label={t('status.payDay')} style={{ marginTop: 10 }}>
            {[10, 15, 20, 25, 31].map((n) => {
              const on = (value.payDay ?? 15) === n;
              return (
                <button key={n} type="button" className="chip" role="radio" aria-checked={on} data-active={on} onClick={() => set('payDay', n)} data-pay-day={n}>
                  {n === 31 ? t('status.payDayLast') : t('status.payDayN', { n })}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {value.type === 'company' && (
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label={t('customer.companyName')} value={value.companyName ?? ''} onChange={(e) => set('companyName', e.currentTarget.value)} autoCapitalize="words" />
          <TextInput label="TRN" description={t('customer.trnHint')} value={value.trn ?? ''} onChange={(e) => set('trn', e.currentTarget.value)} />
          <TextInput label={t('customer.address')} value={value.address ?? ''} onChange={(e) => set('address', e.currentTarget.value)} />
          <TextInput label="Email" type="email" value={value.email ?? ''} onChange={(e) => set('email', e.currentTarget.value)} />
        </SimpleGrid>
      )}
      <Select
        label={t('customer.source')}
        placeholder={t('common.notSet')}
        clearable
        value={value.source ?? null}
        onChange={(v) => set('source', (v ?? undefined) as CustomerInput['source'])}
        data={['referral', 'google_maps', 'social', 'signage', 'repeat', 'other'].map((s) => ({ value: s, label: t(`source.${s}`) }))}
      />
      <Textarea label={t('common.notes')} placeholder={t('customer.notesHint')} autosize minRows={2} value={value.notes ?? ''} onChange={(e) => set('notes', e.currentTarget.value)} />
    </Stack>
  );
}

export function VehicleFields({ value, onChange, compact, plateOnly }: { value: VehicleInput; onChange: (v: VehicleInput) => void; compact?: boolean; plateOnly?: boolean }) {
  const { t } = useTranslation();
  const set = <K extends keyof VehicleInput>(k: K, v: VehicleInput[K]) => onChange({ ...value, [k]: v });
  const extra = (
    <Stack gap="sm">
      <SimpleGrid cols={{ base: 2, sm: 3 }}>
        <TextInput label={t('vehicle.year')} inputMode="numeric" value={value.year?.toString() ?? ''} onChange={(e) => set('year', Number(e.currentTarget.value.replace(/\D/g, '')) || undefined)} />
        <TextInput label={t('vehicle.engine')} placeholder="2.5" value={value.engine ?? ''} onChange={(e) => set('engine', e.currentTarget.value)} />
        <TextInput label={t('vehicle.color')} value={value.color ?? ''} onChange={(e) => set('color', e.currentTarget.value)} />
      </SimpleGrid>
      {/* The body (v0.46, a fleet's reports): chosen, or — empty — the one the make and model tell, shown greyed. */}
      <Select
        label={t('vehicle.body')}
        value={value.type ?? null}
        clearable
        placeholder={(() => {
          const guess = vehicleTypeOf(value.make, value.model);
          return guess ? t(`vehicle.bodyTypes.${guess}`) : undefined;
        })()}
        data={VEHICLE_TYPES.map((k) => ({ value: k, label: t(`vehicle.bodyTypes.${k}`) }))}
        onChange={(k) => set('type', (k as VehicleType | null) ?? undefined)}
      />
      <TextInput label="VIN" maxLength={17} value={value.vin ?? ''} onChange={(e) => set('vin', e.currentTarget.value.toUpperCase())} styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)', letterSpacing: '0.06em' } }} />
      <Textarea label={t('common.notes')} autosize minRows={2} value={value.notes ?? ''} onChange={(e) => set('notes', e.currentTarget.value)} />
    </Stack>
  );
  return (
    <Stack gap="md">
      <PlateInput value={value.plate} onChange={(p: Plate) => set('plate', p)} />
      {/* v1.69: the plate is another car's — what it is and what to do with the job right under it, not under the fields. */}
      {!plateOnly && (
        <>
          <SimpleGrid cols={2}>
            <TextInput label={t('vehicle.make')} required placeholder="Toyota" value={value.make} onChange={(e) => set('make', e.currentTarget.value)} />
            <TextInput label={t('vehicle.model')} required placeholder="Camry" value={value.model} onChange={(e) => set('model', e.currentTarget.value)} />
          </SimpleGrid>
          {compact ? <More label={t('vehicle.moreFields')}>{extra}</More> : extra}
        </>
      )}
    </Stack>
  );
}

/** What of «Ещё» was changed in the card (v1.69): the company, TRN, the language… — a new customer for the job takes them. */
function moreOf(v: CustomerInput, was: Customer): Partial<CustomerInput> {
  const out: Partial<CustomerInput> = {};
  for (const k of Object.keys(v) as (keyof CustomerInput)[]) {
    if (k === 'name' || k === 'phone') continue;
    if (JSON.stringify(v[k] ?? '') !== JSON.stringify(was[k] ?? '')) (out as Record<string, unknown>)[k] = v[k];
  }
  return out;
}
const moreChanged = (v: CustomerInput, was: Customer) => Object.keys(moreOf(v, was)).length > 0;

/**
 * A customer's card to fill in or change. The name or phone typed may be someone already in the base:
 * on a job (`orderId`) they show under the fields — one tap, the job (and its car) is theirs; a new
 * customer (`onPick`) — one tap opens the one that is there instead of making a second.
 */
export function CustomerModal({
  opened,
  onClose,
  customer,
  onSaved,
  orderId,
  onPick,
  initial,
}: {
  opened: boolean;
  onClose: () => void;
  customer?: Customer;
  onSaved?: (c: Customer) => void;
  orderId?: string;
  onPick?: (c: Customer) => void;
  /** A new customer's card opens with this filled in (v0.78: a WhatsApp chat's number and name). */
  initial?: Partial<CustomerInput>;
}) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  // Its phone or name takes the keyboard as it opens (ui/keyboard.ts, v1.40.5).
  useKeyboardOnOpen(opened);
  const [v, setV] = useState<CustomerInput>(EMPTY_CUSTOMER);
  useEffect(() => {
    // The phone shown as the header shows it, «+971 50 123 4567» (Л3: «+971501234567» in the field); saving makes it E.164 again.
    if (opened) setV(customer ? { ...customer, phone: customer.phone ? formatPhone(customer.phone) : '' } : { ...EMPTY_CUSTOMER, ...initial });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, customer]);
  // Only what was typed here is looked up (not the name the card opened with).
  const typedName = v.name !== (customer?.name ?? '') ? v.name : '';
  const typedPhone = v.phone.replace(/\D/g, '') !== (customer?.phone ?? '').replace(/\D/g, '') ? v.phone : '';
  const found = useScreenLiveQuery(() => ((orderId || onPick) && opened ? suggestCustomers(typedPhone, typedName, 3, customer?.id) : []), [orderId, opened, typedName, typedPhone, customer?.id]) ?? [];
  const pick = (c: Customer) =>
    run(async () => {
      if (orderId) {
        await setJobCustomer(orderId, c.id);
        haptic('success');
      } else onPick?.(c);
      onClose();
    });
  const suggestions = found.length > 0 && (
    <Stack gap={8}>
      {found.map((c) => (
        <button key={c.id} type="button" className="suggest rise-enter" onClick={() => void pick(c)}>
          <PersonAvatar name={(c.type === 'company' && c.companyName) || c.name} company={c.type === 'company'} size={32} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <Text size="sm" fw={600} lineClamp={1}>
              {(c.type === 'company' && c.companyName) || c.name || t('customer.noName')}
            </Text>
            {c.phone && (
              <Text size="xs" c="dimmed" lineClamp={1}>
                {formatPhone(c.phone)}
              </Text>
            )}
          </span>
          <Text size="sm" c="cobalt.6" fw={600} style={{ flexShrink: 0 }}>
            {t('newOrder.useThis')}
          </Text>
        </button>
      ))}
    </Stack>
  );
  const save = () =>
    run(async () => {
      if (customer) {
        await updateCustomer(customer.id, v);
        onSaved?.({ ...customer, ...v });
      } else onSaved?.(await createCustomer(v));
      onClose();
    }, 'common.saved');
  // v0.99 (audit П3): the number typed is someone's in the base — he is the main button; a second customer with the same
  // number only by the second one (two cards with one number split his debts).
  const digits = (s: string) => s.replace(/\D/g, '').slice(-9);
  const samePhone = typedPhone && digits(typedPhone).length >= 9 ? found.find((c) => c.phone && digits(c.phone) === digits(typedPhone)) : undefined;
  // v0.99 (audit П2): on a job, a customer who had a number gets another one typed over it — likely another person
  // brought the car: «Новый клиент для заказа» first; changing this one (in every job, debt and statement) second.
  const another = !!orderId && !!customer && !samePhone && !!customer.phone && !!typedPhone;
  // A digit or two put right, or a company's number (v1.18.6, stress audit А5): «Исправить номер» first, a new customer second.
  const fixFirst = another && (phoneNear(customer!.phone, typedPhone) || customer!.type === 'company');
  // v1.69 (the owner: «изменения данных клиентов… не существующие данные, а просто изменить на новые данные, а тот клиент
  // оставался в системе как было»): on a job, whatever is typed differently may be another person — «Новый клиент для заказа» is
  // always there, and it takes what was typed here (the name, a number typed, the company, TRN…); the customer it had stays as
  // they were, and so does their car when it has visits of theirs (`keepOwner`).
  const others = useScreenLiveQuery(() => (orderId && customer && opened ? otherJobsCount(customer.id, orderId) : 0), [orderId, customer?.id, opened]) ?? 0;
  // (A blank one made at check-in is simply filled in.)
  const known = !!customer && (!!customer.name.trim() || !!customer.phone || !!customer.companyName);
  const changed = !!orderId && known && !samePhone && (!!typedName.trim() || !!typedPhone.trim() || moreChanged(v, customer!));
  // A name typed over one of a customer with other jobs, not a fix of it: another person first.
  const newFirst = changed && !another && !!typedName.trim() && !nameNear(customer!.name, typedName) && others > 0;
  const saveAsNew = () =>
    run(async () => {
      const c = await createCustomer({ ...EMPTY_CUSTOMER, ...(customer ? moreOf(v, customer) : {}), name: v.name, phone: !customer || typedPhone ? v.phone : '' });
      await setJobCustomer(orderId!, c.id, { keepOwner: true });
      haptic('success');
      onSaved?.(c);
      onClose();
    }, 'common.saved');
  const nameRef = useRef<HTMLInputElement>(null);
  // A compact card (v0.81, the user's brief: «имя, один контактный номер для звонка и WhatsApp и кнопка «Сохранить». Все
  // поля и кнопка доступны без прокрутки»): two rows and «Сохранить» right under them — in sight above the keyboard;
  // everything else under «Ещё». v0.99 (audit П11): the number first, as in «Новый заказ» — it finds the person.
  return (
    <Modal opened={opened} onClose={onClose} title={customer ? t('customer.edit') : t('customer.new')} size="md" classNames={{ content: 'sheet-grouped customer-sheet' }}>
      <Stack gap="md">
        <div className="ios-group">
          <FormRow label={t('customer.phoneWa')}>
            <TextInput
              aria-label={t('customer.phone')}
              type="tel"
              inputMode="tel"
              placeholder="050 123 4567"
              value={v.phone}
              onChange={(e) => setV({ ...v, phone: e.currentTarget.value })}
              data-autofocus={!customer?.phone || undefined}
              autoComplete="off"
              enterKeyHint="next"
              onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && (e.preventDefault(), nameRef.current?.focus())}
              w="100%"
            />
          </FormRow>
          <FormRow label={t('customer.name')}>
            <TextInput
              ref={nameRef}
              aria-label={t('customer.name')}
              placeholder={t('newOrder.namePlaceholder')}
              value={v.name}
              onChange={(e) => setV({ ...v, name: e.currentTarget.value })}
              data-autofocus={!!customer?.phone || undefined}
              autoCapitalize="words"
              autoComplete="off"
              enterKeyHint="done"
              onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && (e.preventDefault(), void (samePhone ? pick(samePhone) : (another && !fixFirst) || newFirst ? saveAsNew() : save()))}
              w="100%"
            />
          </FormRow>
        </div>
        {samePhone ? (
          <>
            <Button size="lg" fullWidth onClick={() => void pick(samePhone)} loading={busy} data-its-them>
              {t('customer.itsThem', { name: (samePhone.type === 'company' && samePhone.companyName) || samePhone.name || formatPhone(samePhone.phone) })}
            </Button>
            <Button variant="subtle" fullWidth onClick={save} loading={busy}>
              {t('customer.saveAnyway')}
            </Button>
          </>
        ) : (
          <>
            {suggestions}
            {fixFirst ? (
              <>
                <Button size="lg" fullWidth onClick={save} loading={busy} data-fix-phone>
                  {t('customer.fixPhone')}
                </Button>
                <Button variant="subtle" fullWidth onClick={() => void saveAsNew()} loading={busy} data-new-for-job>
                  {t('customer.newForJob')}
                </Button>
              </>
            ) : another || newFirst ? (
              <>
                <Button size="lg" fullWidth onClick={() => void saveAsNew()} loading={busy} data-new-for-job>
                  {t('customer.newForJob')}
                </Button>
                <Button variant="subtle" fullWidth onClick={save} loading={busy} data-fix-customer>
                  {t('customer.fixThis')}
                </Button>
              </>
            ) : changed ? (
              <>
                <Button size="lg" fullWidth onClick={save} loading={busy} data-fix-customer>
                  {t('customer.fixThis')}
                </Button>
                <Button variant="subtle" fullWidth onClick={() => void saveAsNew()} loading={busy} data-new-for-job>
                  {t('customer.newForJob')}
                </Button>
              </>
            ) : (
              <Button size="lg" fullWidth onClick={save} loading={busy}>
                {t('common.save')}
              </Button>
            )}
          </>
        )}
        <More label={t('customer.more')}>
          <CustomerMore value={v} onChange={setV} />
        </More>
      </Stack>
    </Modal>
  );
}

/**
 * A car's card to fill in or change. On a job (`orderId`, v1.69 — the owner: «перепутал… номер автомобиля и данные совсем
 * относятся к другому автомобилю… такой же номер существовал, система не позволяла изменить»): a plate typed that is another
 * car's — the job goes to that car (its customer — the car's owner, or kept); a plate nobody has over a car with other visits —
 * a new car for the job first. The car the job was on stays as it was. Away from a job, another car's plate opens that car.
 */
export function VehicleModal({ opened, onClose, vehicle, customerId, onSaved, orderId, onMoved }: { opened: boolean; onClose: () => void; vehicle?: Vehicle; customerId?: string; onSaved?: (v: Vehicle) => void; orderId?: string; onMoved?: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const navigate = useNavigate();
  const [v, setV] = useState<VehicleInput>(EMPTY_VEHICLE);
  // The job's customer follows the car's owner, and the car's photos of this visit go with the job — unless taken off.
  const [follow, setFollow] = useState(true);
  const [photos, setPhotos] = useState(true);
  useEffect(() => {
    if (!opened) return;
    setV(vehicle ? { ...vehicle } : EMPTY_VEHICLE);
    setFollow(true);
    setPhotos(true);
  }, [opened, vehicle]);
  const typedKey = hasPlate(v.plate) ? `${v.plate.emirate}|${plateSearchKey(normalizePlate(v.plate))}` : '';
  const ownKey = vehicle && hasPlate(vehicle.plate) ? `${vehicle.plate.emirate}|${plateSearchKey(normalizePlate(vehicle.plate))}` : '';
  const plateChanged = !!vehicle && !!typedKey && typedKey !== ownKey;
  const found = useScreenLiveQuery(async () => (opened && plateChanged ? ((await findVehicleByPlate(v.plate)) ?? null) : null), [opened, plateChanged, typedKey]);
  const other = found && found.vehicle.id !== vehicle?.id ? found : null;
  const job = useScreenLiveQuery(() => (opened && orderId ? jobCarFacts(orderId) : undefined), [opened, orderId]);
  const otherOwner = !!other && !!job && other.vehicle.customerId !== job.customerId;
  const ownerName = other?.owner ? (other.owner.type === 'company' && other.owner.companyName) || other.owner.name || formatPhone(other.owner.phone) : '';
  const moved = (u: CarUndo, car: Pick<Vehicle, 'make' | 'model' | 'plate'>) => {
    haptic('success');
    onClose();
    onMoved?.();
    undoToast(t('vehicle.jobMoved', { n: job?.number ?? '', car: [[car.make, car.model].filter(Boolean).join(' '), formatPlate(car.plate)].filter(Boolean).join(' · ') }), t('common.undo'), () => void undoJobVehicle(u));
  };
  const toOther = () =>
    run(async () => {
      if (!other || !orderId) return;
      const u = await setJobVehicle(orderId, other.vehicle.id, { customer: otherOwner && follow, photos });
      moved(u, other.vehicle);
    });
  const toNew = () =>
    run(async () => {
      if (!orderId) return;
      const u = await setJobNewVehicle(orderId, v, { photos });
      moved(u, v);
    });
  const save = () =>
    run(async () => {
      if (vehicle) {
        await updateVehicle(vehicle.id, v);
        onSaved?.({ ...vehicle, ...v });
      } else if (customerId) onSaved?.(await createVehicle(customerId, v));
      onClose();
    }, 'common.saved');
  // On a job, a new plate over a car with other visits is most likely another car: a new one for the job first.
  const onJob = !!orderId && !!job && plateChanged && !other;
  const newFirst = onJob && job.visits > 0;
  const photoChip = !!orderId && !!job && job.photos > 0 && (!!other || onJob) && (
    <button type="button" className="chip" data-active={photos} onClick={() => (haptic('selection'), setPhotos((x) => !x))} data-car-photos>
      {t('vehicle.visitPhotos', { n: job.photos })}
    </button>
  );
  return (
    <Modal opened={opened} onClose={onClose} title={vehicle ? t('vehicle.edit') : t('vehicle.new')} size="lg">
      <VehicleFields value={v} onChange={setV} plateOnly={!!other} />
      {other ? (
        <Stack gap="sm" mt="lg">
          <div className="suggest rise-enter" data-plate-taken>
            <span style={{ flex: 1, minWidth: 0 }}>
              <Text size="xs" c="dimmed">
                {t('vehicle.plateTaken')}
              </Text>
              <Text size="sm" fw={600} lineClamp={1}>
                {[[other.vehicle.make, other.vehicle.model].filter(Boolean).join(' '), ownerName].filter(Boolean).join(' · ')}
              </Text>
            </span>
            <PlateText plate={other.vehicle.plate} size="xs" />
          </div>
          {orderId && job ? (
            <>
              {otherOwner && (
                <div>
                  <Text size="sm" fw={500} mb={6}>
                    {t('vehicle.jobCustomer')}
                  </Text>
                  <div className="chip-row wrap">
                    <button type="button" className="chip" data-active={follow} onClick={() => setFollow(true)} data-car-owner>
                      {t('vehicle.ownerChip', { name: ownerName || t('customer.noName') })}
                    </button>
                    <button type="button" className="chip" data-active={!follow} onClick={() => setFollow(false)} data-car-keep>
                      {t('vehicle.keepChip', { name: job.customerName || t('customer.noName') })}
                    </button>
                  </div>
                </div>
              )}
              {photoChip && <div className="chip-row wrap">{photoChip}</div>}
              <Button size="lg" fullWidth onClick={() => void toOther()} loading={busy} data-its-car>
                {t('vehicle.jobToCar')}
              </Button>
            </>
          ) : (
            <Button size="lg" fullWidth onClick={() => (onClose(), navigate(`/vehicles/${other.vehicle.id}`))} data-open-car>
              {t('vehicle.openCar')}
            </Button>
          )}
          <Button variant="subtle" fullWidth onClick={onClose}>
            {t('common.cancel')}
          </Button>
        </Stack>
      ) : onJob ? (
        <Stack gap="sm" mt="lg">
          {photoChip && <div className="chip-row wrap">{photoChip}</div>}
          {newFirst ? (
            <>
              <Button size="lg" fullWidth onClick={() => void toNew()} loading={busy} data-new-car>
                {t('vehicle.newCarForJob')}
              </Button>
              <Button variant="subtle" fullWidth onClick={save} loading={busy} data-fix-car>
                {t('vehicle.fixCar')}
              </Button>
            </>
          ) : (
            <>
              <Button size="lg" fullWidth onClick={save} loading={busy} data-fix-car>
                {t('vehicle.fixCar')}
              </Button>
              <Button variant="subtle" fullWidth onClick={() => void toNew()} loading={busy} data-new-car>
                {t('vehicle.newCarForJob')}
              </Button>
            </>
          )}
        </Stack>
      ) : (
        <Group justify="flex-end" mt="lg">
          <Button variant="default" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={save} loading={busy}>
            {t('common.save')}
          </Button>
        </Group>
      )}
    </Modal>
  );
}
