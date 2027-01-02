import {
  ActionIcon,
  Alert,
  Box,
  Button,
  FileButton,
  Grid,
  Group,
  Image,
  Modal,
  NavLink,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  ThemeIcon,
  Title,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import {
  IconActivityHeartbeat,
  IconAlertTriangle,
  IconBolt,
  IconDots,
  IconDroplet,
  IconPackage,
  IconSpeakerphone,
  IconTruck,
  IconArrowDownLeft,
  IconBuildingStore,
  IconCategory,
  IconCheck,
  IconDeviceMobile,
  IconDevices,
  IconDatabase,
  IconDownload,
  IconFileText,
  IconList,
  IconListCheck,
  IconPlus,
  IconSettings,
  IconTemplate,
  IconTool,
  IconTrash,
  IconUpload,
  IconUsers,
  IconUsersGroup,
  IconHammer,
  type Icon,
} from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { db, uid } from '../../db/db';
import { dubaiDate, formatDateTime } from '../../domain/dates';
import { MARKUP_STEPS } from '../../domain/markup';
import { formatAed } from '../../domain/money';
import { incomeCategoryName, KEPT_INCOME } from '../../domain/incomeCategories';
import type { Employee, ExpenseCategory, IncomeCategory, JobTemplate, Settings, TemplateItem } from '../../domain/types';
import { saveBackupFile, wipeAll } from '../../services/backup';
import { RestoreModal } from './RestoreModal';
import { ServerCard } from './ServerCard';
import { TeamTab } from '../account/TeamTab';
import { loadDemoData } from '../../services/demo';
import { syncConfig, useSync } from '../../services/sync/config';
import { accountNow } from '../../services/sync/identity';
import { addIncomeCategory, loadIncomeCategories, saveIncomeCategory } from '../../services/incomeCategories';
import { AiMark } from '../ai/Ai';
import { blobToDataUrl } from '../../services/media';
import { shrinkPhoto } from '../../services/photoSize';
import { pointIn, pointText } from '../../domain/garagePlace';
import { saveCategory, saveSettings, saveTemplate } from '../../services/settings';
import { positionName } from '../../domain/payroll';
import { EmployeeSheet, newEmployee, usePositions } from '../money/Employee';
import { ConfirmModal, List, ListRow, MoneyInput, PageHeader, PageSkeleton, StickyBar, PersonAvatar } from '../../ui/components';
import { SetupChecklist } from '../board/BoardNotices';
import { AppVersion, DeskDeviceTab, GarageCard, OwnScreenRows, PhoneDeviceRows } from './DeviceRows';
import { formatBytes, insecureContext, requestPersistence, useBackupAge, useStorageInfo } from '../../ui/device';
import { useAction, useLang, usePhone, useSettings } from '../../ui/hooks';
import { useInstall } from '../../ui/pwa';
import { hasUnsaved, useMarkUnsaved } from '../../ui/unsaved';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { SimpleGrid } from '../../ui/SimpleGrid';
import { useTabScroll } from '../../ui/tabScroll';
import { ListsTab } from './ListsTab';
import { ServicesTab } from './ServicesTab';
import { LabourTab } from './LabourTab';
import { EaglecartImportCard, EaglecartUndoRow } from './EaglecartImport';
import { expenseCatName } from '../../domain/expenseCats';
import { COUNTRIES } from '../../domain/countries';
import { feature, PRODUCT_FILE } from '../../product';

function Card({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <Box className="surface" p="md">
      <Title order={5}>{title}</Title>
      {description && (
        <Text size="xs" c="dimmed" mt={2}>
          {description}
        </Text>
      )}
      <Box mt="md">{children}</Box>
    </Box>
  );
}

function useDraft(s: Settings) {
  const [v, setV] = useState(s);
  useEffect(() => setV(s), [s]);
  const set = (p: Partial<Settings>) => setV((x) => ({ ...x, ...p }));
  const dirty = JSON.stringify(v) !== JSON.stringify(s);
  return { v, set, setV, dirty };
}

function SaveBar({ dirty, onSave, busy }: { dirty: boolean; onSave: () => void; busy: boolean }) {
  const { t } = useTranslation();
  useMarkUnsaved(dirty);
  if (!dirty) return null;
  return (
    <StickyBar>
      <Group justify="space-between" wrap="nowrap">
        <Text size="sm" fw={600}>
          {t('settings.unsaved')}
        </Text>
        <Button onClick={onSave} loading={busy}>
          {t('common.save')}
        </Button>
      </Group>
    </StickyBar>
  );
}

/**
 * Where the garage is (v1.93): what «/» in a chat sends — its point (from the Google Maps link or typed as two numbers), the
 * landmarks, a photo of the gate. The garage's own place, whatever the phone's.
 */
function GaragePlaceCard({ v, set }: { v: Settings; set: (p: Partial<Settings>) => void }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const place = v.place ?? {};
  const [typed, setTyped] = useState(place.point ? pointText(place.point) : '');
  const fromLink = pointIn(v.googleMapsUrl);
  const point = pointIn(typed);
  const put = (p: Partial<NonNullable<Settings['place']>>) => set({ place: { ...place, ...p } });
  return (
    <Card title={t('settings.place.title')} description={t('settings.place.hint')}>
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <TextInput
          label={t('settings.place.point')}
          placeholder="25.204800, 55.270800"
          value={typed}
          inputMode="decimal"
          error={typed.trim() && !point ? t('settings.place.bad') : undefined}
          onChange={(e) => {
            const x = e.currentTarget.value;
            setTyped(x);
            const p = pointIn(x);
            if (p || !x.trim()) put({ point: p });
          }}
          rightSectionWidth={fromLink && (!point || pointText(point) !== pointText(fromLink)) ? 120 : undefined}
          rightSection={
            fromLink && (!point || pointText(point) !== pointText(fromLink)) ? (
              <Button
                size="compact-sm"
                variant="light"
                onClick={() => {
                  setTyped(pointText(fromLink));
                  put({ point: fromLink });
                }}
                data-place-from-link
              >
                {t('settings.place.fromLink')}
              </Button>
            ) : undefined
          }
          data-place-point
        />
        <Textarea label={t('settings.place.landmarks')} value={place.landmarks ?? ''} onChange={(e) => put({ landmarks: e.currentTarget.value })} autosize minRows={1} maxRows={4} data-place-landmarks />
      </SimpleGrid>
      <Group gap="md" mt="sm" wrap="nowrap">
        {place.photo ? <Image src={place.photo} h={72} w={96} fit="cover" radius="md" alt="" /> : null}
        <Group gap="xs" wrap="nowrap">
          <FileButton
            accept="image/*"
            onChange={(f) =>
              f &&
              run(async () => {
                const small = (await shrinkPhoto(f, 1280)) ?? f;
                put({ photo: await blobToDataUrl(small) });
              })
            }
          >
            {(props) => (
              <Button variant="default" size="sm" {...props} data-place-photo>
                {t(place.photo ? 'settings.place.photoAgain' : 'settings.place.photo')}
              </Button>
            )}
          </FileButton>
          {place.photo && (
            <Button variant="subtle" color="red" size="sm" onClick={() => put({ photo: undefined })}>
              {t('common.delete')}
            </Button>
          )}
        </Group>
      </Group>
    </Card>
  );
}

function BusinessTab({ s }: { s: Settings }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const { v, set, dirty } = useDraft(s);
  return (
    <Stack gap="md">
      <Card title={t('settings.identity')}>
        <Group gap="md" mb="md" wrap="nowrap">
          {v.logoDataUrl ? (
            <Image src={v.logoDataUrl} h={64} w={64} fit="contain" radius="md" bg="var(--mantine-color-white)" p={4} />
          ) : (
            <ThemeIcon size={64} radius="md" variant="light" color="gray">
              <IconBuildingStore size={30} />
            </ThemeIcon>
          )}
          {/* «Удалить» beside «Загрузить логотип», on its line (Р8: it fell under it, out of line). */}
          <Group gap="xs" wrap="nowrap">
            <FileButton accept="image/png,image/jpeg" onChange={(f) => f && run(async () => set({ logoDataUrl: await blobToDataUrl(f) }))}>
              {(props) => (
                <Button variant="default" size="sm" {...props}>
                  {t('settings.logo')}
                </Button>
              )}
            </FileButton>
            {v.logoDataUrl && (
              <Button variant="subtle" color="red" size="sm" onClick={() => set({ logoDataUrl: undefined })}>
                {t('common.delete')}
              </Button>
            )}
          </Group>
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label={t('settings.name')} value={v.name} onChange={(e) => set({ name: e.currentTarget.value })} />
          <Select label={t('start.country')} data={COUNTRIES.map((c) => ({ value: c, label: t(`start.countries.${c}`) }))} value={v.country ?? null} onChange={(c) => c && set({ country: c })} data-settings-country />
          <TextInput label="TRN" value={v.trn} onChange={(e) => set({ trn: e.currentTarget.value })} />
          {/* The right-hand side of the document header, as on the garage's invoices. */}
          <TextInput label={t('settings.nameAr')} dir="rtl" value={v.nameAr ?? ''} onChange={(e) => set({ nameAr: e.currentTarget.value })} />
          <TextInput label={t('settings.addressAr')} dir="rtl" value={v.addressAr ?? ''} onChange={(e) => set({ addressAr: e.currentTarget.value })} />
        </SimpleGrid>
      </Card>
      <Card title={t('settings.contacts')}>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label={t('customer.address')} value={v.address} onChange={(e) => set({ address: e.currentTarget.value })} />
          <TextInput label={t('customer.phone')} type="tel" value={v.phone} onChange={(e) => set({ phone: e.currentTarget.value })} />
          <TextInput label="Email" type="email" value={v.email} onChange={(e) => set({ email: e.currentTarget.value })} />
          <TextInput label={t('settings.maps')} value={v.googleMapsUrl} onChange={(e) => set({ googleMapsUrl: e.currentTarget.value })} />
        </SimpleGrid>
        <Textarea mt="sm" label={t('settings.bank')} value={v.bankDetails} onChange={(e) => set({ bankDetails: e.currentTarget.value })} autosize minRows={2} />
      </Card>
      <GaragePlaceCard v={v} set={set} />
      <SaveBar dirty={dirty} busy={busy} onSave={() => run(() => saveSettings({ ...v, setupDone: true }), 'common.saved')} />
    </Stack>
  );
}

function RulesTab({ s }: { s: Settings }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const { v, set, dirty } = useDraft(s);
  return (
    <Stack gap="md">
      <Card title={t('settings.pricing')} description={t('settings.pricingHint')}>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <NumberInput label={t('settings.vatRate')} suffix=" %" decimalScale={2} value={v.vatRateBp / 100} onChange={(x) => set({ vatRateBp: Math.round(Number(x) * 100) })} />
          {/* v1.137: a part's markup by its cost, three steps (domain/markup.ts); work outside — the one it was. */}
          {([0, 1, 2] as const).map((k) => (
            <NumberInput
              key={k}
              label={t('settings.markupStep', { of: t(`settings.markupOf.${k}`) })}
              suffix=" %"
              min={0}
              value={(v.partMarkup ?? MARKUP_STEPS)[k] / 100}
              onChange={(x) => {
                const next = [...(v.partMarkup ?? MARKUP_STEPS)] as [number, number, number];
                next[k] = Math.max(0, Math.round(Number(x) * 100)) || 0;
                set({ partMarkup: next });
              }}
            />
          ))}
          <NumberInput label={t('settings.markup')} suffix=" %" min={0} value={v.defaultMarkupBp / 100} onChange={(x) => set({ defaultMarkupBp: Math.round(Number(x) * 100) })} />
          {/* No «Нормо-час» (v1.69, PC audit Р1): nothing counted with it — labour is priced by «Оплата труда». The switch at
              the right, as everywhere in the app (Р5: it stood left of its words). */}
          <Switch labelPosition="left" className="switch-row switch-low" label={t('settings.pricesIncludeVat')} checked={v.pricesIncludeVat} onChange={(e) => set({ pricesIncludeVat: e.currentTarget.checked })} />
        </SimpleGrid>
      </Card>
      <Card title={t('settings.protection')} description={t('settings.protectionHint')}>
        {/* No-call limit, parking and diagnostics fees were dropped with the fast check-in. */}
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <MoneyInput label={t('settings.prepayThreshold')} value={v.prepaymentThresholdFils} onChange={(x) => set({ prepaymentThresholdFils: x ?? 0 })} />
          <NumberInput label={t('settings.validity')} value={v.estimateValidityDays} min={1} onChange={(x) => set({ estimateValidityDays: Number(x) || 7 })} />
        </SimpleGrid>
      </Card>
      <Card title={t('settings.warranty')}>
        <SimpleGrid cols={2}>
          <NumberInput label={t('settings.warrantyMonths')} value={v.warrantyLaborMonths} min={0} onChange={(x) => set({ warrantyLaborMonths: Number(x) || 0 })} />
          <NumberInput label={t('settings.warrantyKm')} value={v.warrantyLaborKm} min={0} thousandSeparator=" " onChange={(x) => set({ warrantyLaborKm: Number(x) || 0 })} />
        </SimpleGrid>
      </Card>
      <Card title={t('settings.board')} description={t('settings.boardHint')}>
        <SimpleGrid cols={2}>
          <NumberInput label={t('settings.warnHours')} value={v.boardWarnHours} min={0} onChange={(x) => set({ boardWarnHours: Number(x) || 0 })} />
          <NumberInput label={t('settings.alertHours')} value={v.boardAlertHours} min={0} onChange={(x) => set({ boardAlertHours: Number(x) || 0 })} />
        </SimpleGrid>
      </Card>
      <SaveBar dirty={dirty} busy={busy} onSave={() => run(() => saveSettings(v), 'common.saved')} />
    </Stack>
  );
}

function TextsTab({ s }: { s: Settings }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const { v, setV, dirty } = useDraft(s);
  const pair = (key: 'intakeTerms' | 'warrantyText' | 'docFooter') => (
    <Card title={t(`settings.${key}`)}>
      <SimpleGrid cols={{ base: 1, md: 2 }}>
        {(['ru', 'en'] as const).map((lang) => (
          <Textarea key={lang} label={lang === 'ru' ? 'Русский' : 'English'} autosize minRows={3} value={v[key][lang] ?? ''} onChange={(e) => setV({ ...v, [key]: { ...v[key], [lang]: e.currentTarget.value } })} />
        ))}
      </SimpleGrid>
      {key === 'warrantyText' && (
        <Text size="xs" c="dimmed" mt={8}>
          {t('settings.warrantyKeys')}
        </Text>
      )}
    </Card>
  );
  return (
    <Stack gap="md">
      <Alert>{t('settings.textsHint')}</Alert>
      {pair('intakeTerms')}
      {pair('warrantyText')}
      {pair('docFooter')}
      <Card title={t('settings.docFooterAr')}>
        <Textarea dir="rtl" autosize minRows={2} value={v.docFooterAr ?? ''} onChange={(e) => setV({ ...v, docFooterAr: e.currentTarget.value })} />
      </Card>
      <SaveBar dirty={dirty} busy={busy} onSave={() => run(() => saveSettings(v), 'common.saved')} />
    </Stack>
  );
}

function StaffTab() {
  const { t } = useTranslation();
  const lang = useLang();
  const list = useLiveQuery(() => db.employees.toArray(), []);
  const positions = usePositions();
  const [edit, setEdit] = useState<Employee | null>(null);
  // v1.25: the same card as in «Зарплаты» — his position (the garage's own too), the salary from which month, working or not.
  const sorted = [...(list ?? [])].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  return (
    <Stack gap="md">
      <List>
        {sorted.map((e) => (
          <ListRow
            key={e.id}
            onClick={() => setEdit(e)}
            chevron
            left={<PersonAvatar name={e.name} muted={!e.active} />}
            title={e.name}
            subtitle={[positionName(e.role, positions, lang) || t('salary.noRole'), `${t('salary.salary')} ${formatAed(e.monthlySalaryFils)}`, e.active ? '' : t('salary.gone')].filter(Boolean).join(' · ')}
          />
        ))}
      </List>
      <Button variant="light" leftSection={<IconPlus size={18} />} w="fit-content" onClick={() => setEdit(newEmployee())} data-staff-add>
        {t('settings.addEmployee')}
      </Button>
      <SheetFor value={edit}>{(e, o) => <EmployeeSheet opened={o} employee={e} onClose={() => setEdit(null)} />}</SheetFor>
    </Stack>
  );
}

function TemplateEditor({ tpl, onClose }: { tpl: JobTemplate | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const [v, setV] = useState<JobTemplate | null>(tpl);
  useEffect(() => setV(tpl), [tpl]);
  if (!v) return null;
  const setItem = (i: number, p: Partial<TemplateItem>) => setV({ ...v, items: v.items.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  // No prices (v1.69, PC audit Р2): a template's lines come without them since v1.62, and nothing else puts them now (З2).
  return (
    <Modal opened onClose={onClose} title={t('settings.template')} size="xl">
      <Stack>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <TextInput label={`${t('item.title')} · RU`} value={v.titleRu} onChange={(e) => setV({ ...v, titleRu: e.currentTarget.value })} />
          <TextInput label={`${t('item.title')} · EN`} value={v.titleEn} onChange={(e) => setV({ ...v, titleEn: e.currentTarget.value })} />
        </SimpleGrid>
        {v.items.map((it, i) => (
          <Box key={i} className="surface-soft" p="sm">
            <Group justify="space-between" mb="xs">
              <Text size="xs" fw={700} c="dimmed">
                #{i + 1}
              </Text>
              <ActionIcon color="gray" variant="subtle" onClick={() => setV({ ...v, items: v.items.filter((_, j) => j !== i) })} aria-label={t('common.delete')}>
                <IconTrash size={16} />
              </ActionIcon>
            </Group>
            <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
              <Select label={t('item.kind.label')} value={it.kind} onChange={(k) => k && setItem(i, { kind: k as TemplateItem['kind'] })} data={(['labor', 'part', 'fee'] as const).map((k) => ({ value: k, label: t(`item.kind.${k}`) }))} allowDeselect={false} />
              <TextInput label="RU" value={it.titleRu} onChange={(e) => setItem(i, { titleRu: e.currentTarget.value })} />
              <TextInput label="EN" value={it.titleEn} onChange={(e) => setItem(i, { titleEn: e.currentTarget.value })} />
              <NumberInput label={t('common.qty')} value={it.qty} decimalScale={2} onChange={(x) => setItem(i, { qty: Number(x) || 0 })} />
            </SimpleGrid>
          </Box>
        ))}
        <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => setV({ ...v, items: [...v.items, { kind: 'labor', block: 'A', titleRu: '', titleEn: '', qty: 1, unit: 'pcs', unitPriceFils: 0 }] })}>
          {t('settings.addLine')}
        </Button>
        <Switch label={t('settings.active')} checked={v.active} onChange={(e) => setV({ ...v, active: e.currentTarget.checked })} />
        <Button loading={busy} onClick={() => run(async () => { await saveTemplate(v); onClose(); }, 'common.saved')}>
          {t('common.save')}
        </Button>
      </Stack>
    </Modal>
  );
}

/**
 * The job templates (the tab once «Прайс»): names and quantities of lines that go together. Without prices since v1.69 (PC
 * audit Р2) — «Шаблоны» in «Добавить позицию» bring lines without them (v1.62), and the chips and name suggestions no longer put
 * them (З2); so no «Стартовый прайс — примерный…» and no «Прайс проверен» to tick.
 */
function PricesTab() {
  const { t } = useTranslation();
  const lang = useLang();
  const list = useLiveQuery(() => db.jobTemplates.toArray(), []);
  const [edit, setEdit] = useState<JobTemplate | null>(null);
  return (
    <Stack gap="md">
      <Button w="fit-content" leftSection={<IconPlus size={18} />} onClick={() => setEdit({ id: uid(), code: `custom_${Date.now()}`, titleRu: '', titleEn: '', items: [], active: true })}>
        {t('settings.newTemplate')}
      </Button>
      <List>
        {list?.map((tpl) => (
          <ListRow
            key={tpl.id}
            onClick={() => setEdit(tpl)}
            chevron
            left={
              <ThemeIcon variant="light" color={tpl.active ? 'cobalt' : 'gray'} size={38} radius="md">
                <IconTemplate size={19} />
              </ThemeIcon>
            }
            title={lang === 'ru' ? tpl.titleRu : tpl.titleEn}
            subtitle={`${t('settings.lines', { n: tpl.items.length })}${tpl.active ? '' : ` · ${t('settings.inactive')}`}`}
          />
        ))}
      </List>
      <TemplateEditor tpl={edit} onClose={() => setEdit(null)} />
    </Stack>
  );
}

const CAT_ICON: Record<string, typeof IconCategory> = {
  parts: IconPackage,
  consumables: IconDroplet,
  rent: IconBuildingStore,
  utilities: IconBolt,
  salaries: IconUsers,
  tools: IconTool,
  marketing: IconSpeakerphone,
  incidents: IconAlertTriangle,
  subcontract: IconTruck,
  other: IconDots,
};

function CategoriesTab() {
  const { t } = useTranslation();
  const lang = useLang();
  const { run } = useAction();
  const list = useLiveQuery(() => db.expenseCategories.toArray(), []);
  const [edit, setEdit] = useState<ExpenseCategory | null>(null);
  return (
    <Stack gap="md">
      <IncomeCategoriesList />
      <div className="group-title">{t('ledger.outs')}</div>
      <Text size="sm" c="dimmed">
        {t('settings.limitHint')}
      </Text>
      <List>
        {list?.map((c) => (
          <ListRow
            key={c.id}
            onClick={() => setEdit(c)}
            chevron
            left={
              <ThemeIcon variant="light" color={c.active ? 'cobalt' : 'gray'} size={38} radius="md">
                {/* Each category its own symbol (Р10: one grid symbol for all of them). */}
                {(() => {
                  const I = CAT_ICON[c.code] ?? IconCategory;
                  return <I size={19} />;
                })()}
              </ThemeIcon>
            }
            title={expenseCatName(c, lang)}
            // v1.107: made by the garage's AI off the expenses' words — renamed or switched off here like any other.
            right={c.ai ? <AiMark size={20} label={t('ai.byAi')} /> : undefined}
            subtitle={c.monthlyLimitFils ? `${t('settings.monthlyLimit')}: ${formatAed(c.monthlyLimitFils)}` : t('settings.noLimit')}
          />
        ))}
      </List>
      <Button w="fit-content" variant="light" leftSection={<IconPlus size={18} />} onClick={() => setEdit({ id: uid(), code: `c_${Date.now()}`, nameRu: '', nameEn: '', monthlyLimitFils: 0, active: true })}>
        {t('common.add')}
      </Button>
      <Modal opened={!!edit} onClose={() => setEdit(null)} title={t('expense.category')}>
        {edit && (
          <Stack>
            <TextInput label="Русский" value={edit.nameRu} onChange={(e) => setEdit({ ...edit, nameRu: e.currentTarget.value })} />
            <TextInput label="English" value={edit.nameEn} onChange={(e) => setEdit({ ...edit, nameEn: e.currentTarget.value })} />
            <MoneyInput label={t('settings.monthlyLimit')} description={t('settings.zeroNoLimit')} value={edit.monthlyLimitFils} onChange={(x) => setEdit({ ...edit, monthlyLimitFils: x ?? 0 })} />
            <Switch label={t('settings.active')} checked={edit.active} disabled={edit.code === 'salaries' || edit.code === 'incidents'} onChange={(e) => setEdit({ ...edit, active: e.currentTarget.checked })} />
            <Button disabled={!edit.nameRu.trim() && !edit.nameEn.trim()} onClick={() => run(async () => { await saveCategory(edit); setEdit(null); }, 'common.saved')}>
              {t('common.save')}
            </Button>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}

/**
 * The categories of money in (v0.26), as the expense ones: a tap — its names in both languages and whether the income
 * sheet offers it («Прочий приход» always); «Добавить» — a new one by its name. Taken out ones stay (entries keep them).
 */
function IncomeCategoriesList() {
  const { t } = useTranslation();
  const lang = useLang();
  const { run } = useAction();
  const list = useLiveQuery(loadIncomeCategories, []);
  const [edit, setEdit] = useState<IncomeCategory | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  return (
    <>
      <div className="group-title">{t('ledger.ins')}</div>
      <List>
        {list?.map((c) => (
          <ListRow
            key={c.id}
            onClick={() => setEdit(c)}
            chevron
            left={
              <ThemeIcon variant="light" color={c.active ? 'green' : 'gray'} size={38} radius="md">
                <IconArrowDownLeft size={19} />
              </ThemeIcon>
            }
            title={incomeCategoryName(c, lang)}
            subtitle={c.active ? undefined : t('settings.inactive')}
          />
        ))}
      </List>
      <Button w="fit-content" variant="light" leftSection={<IconPlus size={18} />} onClick={() => (setName(''), setAdding(true))}>
        {t('common.add')}
      </Button>
      <Modal opened={adding} onClose={() => setAdding(false)} title={t('income.newCategory')}>
        <Stack>
          <TextInput label={t('settings.name')} value={name} onChange={(e) => setName(e.currentTarget.value)} data-autofocus />
          <Button disabled={!name.trim()} onClick={() => run(async () => { await addIncomeCategory(name); setAdding(false); }, 'common.saved')}>
            {t('common.add')}
          </Button>
        </Stack>
      </Modal>
      <Modal opened={!!edit} onClose={() => setEdit(null)} title={t('expense.category')}>
        {edit && (
          <Stack>
            <TextInput label="Русский" value={edit.nameRu} onChange={(e) => setEdit({ ...edit, nameRu: e.currentTarget.value })} />
            <TextInput label="English" value={edit.nameEn} onChange={(e) => setEdit({ ...edit, nameEn: e.currentTarget.value })} />
            <Switch label={t('settings.active')} checked={edit.active} disabled={edit.code === KEPT_INCOME} onChange={(e) => setEdit({ ...edit, active: e.currentTarget.checked })} />
            <Button disabled={!edit.nameRu.trim() && !edit.nameEn.trim()} onClick={() => run(async () => { await saveIncomeCategory(edit); setEdit(null); }, 'common.saved')}>
              {t('common.save')}
            </Button>
          </Stack>
        )}
      </Modal>
    </>
  );
}

function DeviceCard() {
  const { t } = useTranslation();
  const lang = useLang();
  const info = useStorageInfo();
  const install = useInstall();
  const [persisted, setPersisted] = useState<boolean>();
  const isPersisted = persisted ?? info?.persisted;
  const rows: { ok: boolean | undefined; title: string; text: string; action?: ReactNode }[] = [
    {
      ok: install.standalone,
      title: install.standalone ? t('device.installed') : t('device.notInstalled'),
      text: install.standalone ? t('device.installedText') : install.iosManual ? t('device.iosHow') : t('device.installText'),
      action: install.canPrompt ? (
        <Button size="compact-md" leftSection={<IconDeviceMobile size={16} />} onClick={() => void install.install()}>
          {t('device.install')}
        </Button>
      ) : undefined,
    },
    {
      ok: isPersisted,
      title: isPersisted ? t('device.persisted') : t('device.notPersisted'),
      text: isPersisted ? t('device.persistedText') : t('device.notPersistedText'),
      action:
        isPersisted === false ? (
          <Button size="compact-md" variant="light" onClick={async () => setPersisted(await requestPersistence())}>
            {t('device.askPersist')}
          </Button>
        ) : undefined,
    },
    {
      ok: !insecureContext(),
      title: insecureContext() ? t('insecure.title') : t('device.offline'),
      text: insecureContext() ? t('insecure.text') : t('device.offlineText'),
    },
  ];
  return (
    <Card title={t('device.title')} description={info?.usageBytes !== undefined ? t('device.usage', { used: formatBytes(info.usageBytes, lang), free: formatBytes(info.quotaBytes !== undefined ? info.quotaBytes - info.usageBytes : undefined, lang) }) : undefined}>
      <Stack gap="sm">
        {rows.map((r) => (
          <Group key={r.title} gap="sm" wrap="nowrap" align="flex-start">
            <ThemeIcon size={28} radius="xl" variant="light" color={r.ok === undefined ? 'gray' : r.ok ? 'green' : 'orange'} mt={2}>
              {r.ok ? <IconCheck size={16} stroke={2.6} /> : <IconAlertTriangle size={15} />}
            </ThemeIcon>
            <Box style={{ flex: 1, minWidth: 0 }}>
              <Text size="sm" fw={600}>
                {r.title}
              </Text>
              <Text size="xs" c="dimmed" lh={1.4}>
                {r.text}
              </Text>
              {r.action && <Box mt={6}>{r.action}</Box>}
            </Box>
          </Group>
        ))}
      </Stack>
    </Card>
  );
}

function DataTab() {
  // The garage's server (v0.40) first: where the data lives once it is on.
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const counts = useLiveQuery(async () => ({ orders: await db.orders.count(), customers: await db.customers.count(), media: await db.media.count() }), []);
  const backup = useBackupAge();
  const [wipe, setWipe] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  // What deletes everything is folded under one row at the very end, closed each time the tab opens:
  // the red rows come only after a deliberate tap, below the finger, never under it.
  const [reset, setReset] = useState(false);
  return (
    <Stack gap="md">
      <ServerCard />
      {counts && (
        <SimpleGrid cols={3} spacing="sm">
          <Box className="kpi">
            <span className="eyebrow">{t('nav.customers')}</span>
            <span className="value">{counts.customers}</span>
          </Box>
          <Box className="kpi">
            <span className="eyebrow">{t('board.jobs')}</span>
            <span className="value">{counts.orders}</span>
          </Box>
          <Box className="kpi">
            <span className="eyebrow">{t('settings.files')}</span>
            <span className="value">{counts.media}</span>
          </Box>
        </SimpleGrid>
      )}
      <Card title={t('settings.backup')} description={t('settings.backupHint')}>
        <Group gap="sm" mb="md" wrap="nowrap" className="surface-soft" p="sm">
          <ThemeIcon size={36} radius="xl" variant="light" color={backup.due ? 'orange' : 'green'}>
            {backup.due ? <IconAlertTriangle size={18} /> : <IconCheck size={18} stroke={2.6} />}
          </ThemeIcon>
          <div>
            <Text size="sm" fw={600}>
              {backup.at ? t('settings.lastBackup', { date: formatDateTime(backup.at) }) : t('backupReminder.never')}
            </Text>
            <Text size="xs" c="dimmed">
              {t('settings.backupWhere')}
            </Text>
          </div>
        </Group>
        <Group gap="xs">
          <Button leftSection={<IconDownload size={18} />} loading={busy} onClick={() => run(() => saveBackupFile(`${PRODUCT_FILE}-backup-${dubaiDate()}.mygarage`), 'settings.backupDone')}>
            {t('settings.export')}
          </Button>
          {/* (a file put over a garage of the commercial server is an owner's word) */}
          {(accountNow()?.role ?? 'owner') === 'owner' && (
          <FileButton onChange={(f) => f && setRestoreFile(f)}>
            {(props) => (
              <Button variant="default" leftSection={<IconUpload size={18} />} {...props}>
                {t('settings.import')}
              </Button>
            )}
          </FileButton>
          )}
        </Group>
        <Text size="xs" c="dimmed" mt="xs">
          {t('settings.importWarning')}
        </Text>
      </Card>
      {feature('eaglecartImport') && <EaglecartImportCard />}
      <DeviceCard />
      {counts?.orders === 0 && !syncConfig() && (
        <Card title={t('settings.demo')} description={t('settings.demoHint')}>
          <Button variant="light" loading={busy} onClick={() => run(loadDemoData, 'settings.demoLoaded')}>
            {t('settings.loadDemo')}
          </Button>
        </Card>
      )}
      {/* (signed in to the commercial server: «Выйти» takes everything off this device) */}
      {!accountNow() && (
      <List animate className="reset-list">
        <ListRow
          left={
            <span className="row-icon" style={{ background: 'var(--mantine-color-gray-6)' }}>
              <IconTrash size={19} stroke={2} />
            </span>
          }
          title={t('settings.reset')}
          onClick={() => setReset((o) => !o)}
          handlers={{ 'aria-expanded': reset }}
          chevron
        />
        {reset && feature('eaglecartImport') && <EaglecartUndoRow />}
        {reset && <ListRow left={<span className="row-icon" aria-hidden />} title={<span className="danger-text">{t('settings.wipe')}</span>} onClick={() => setWipe(true)} />}
      </List>
      )}
      <RestoreModal file={restoreFile} onClose={() => setRestoreFile(null)} title={t('settings.restoreTitle')} confirmLabel={t('settings.restore')} text={t('settings.restoreText')} />
      <LazySheet opened={wipe}>
        {(o) => (
          <Modal
            opened={o}
            onClose={() => {
              setWipe(false);
              // Typed once, it must be typed again: a reopened sheet never starts with «Удалить» on.
              setConfirmText('');
            }}
            title={t('settings.wipe')}
          >
            <Text size="sm" mb="sm">
              {t('settings.wipeConfirm')}
            </Text>
            <TextInput value={confirmText} onChange={(e) => setConfirmText(e.currentTarget.value)} placeholder="DELETE" autoCapitalize="characters" />
            <Button mt="md" color="red" fullWidth disabled={confirmText.trim().toUpperCase() !== 'DELETE'} onClick={() => run(async () => { await wipeAll(); window.location.reload(); })}>
              {t('common.delete')}
            </Button>
          </Modal>
        )}
      </LazySheet>
    </Stack>
  );
}

// design/calm (the owner's series 5, «Как в iPhone»): on a phone the settings are one list of sections, each on a square of
// its own colour (as in the iPhone's Settings) — a tap opens the section as a screen of its own, «‹» back to the list.
// «Диагностика iPhone» (src/devtools/diag) — last; its code comes only when the section is opened. In every build since 03/12
// (the owner: «обнови основную сборку с этими изменениями»); `__DIAG__` false (vite.config.ts) leaves it out whole.
const DiagSection = __DIAG__ ? lazy(() => import('../../devtools/diag/DiagSection')) : null;
const DIAG_TITLE = { ru: 'Диагностика iPhone', en: 'iPhone diagnostics' };

const TABS: { key: string; icon: Icon; color: string }[] = [
  { key: 'business', icon: IconBuildingStore, color: 'indigo' },
  { key: 'rules', icon: IconSettings, color: 'gray' },
  { key: 'texts', icon: IconFileText, color: 'teal' },
  // The commercial server's people: who is in, asked in, let go (features/account/TeamTab.tsx).
  { key: 'team', icon: IconUsersGroup, color: 'blue' },
  { key: 'staff', icon: IconUsers, color: 'orange' },
  { key: 'prices', icon: IconList, color: 'green' },
  { key: 'labour', icon: IconHammer, color: 'violet' },
  { key: 'lists', icon: IconListCheck, color: 'grape' },
  { key: 'services', icon: IconTool, color: 'cyan' },
  { key: 'categories', icon: IconCategory, color: 'pink' },
  { key: 'data', icon: IconDatabase, color: 'gray' },
  // v1.156: a PC's — a phone has its rows in the list itself (DeviceRows.tsx).
  { key: 'device', icon: IconDevices, color: 'cyan' },
  ...(__DIAG__ ? [{ key: 'diag', icon: IconActivityHeartbeat, color: 'gray' }] : []),
];

export function SettingsPage() {
  const { t, i18n } = useTranslation();
  // The test build's own section is named by its own words (as src/devtools/diag/strings.ts), not the app's dictionaries.
  const tabLabel = (key: string) => (key === 'device' ? t('settings.device') : __DIAG__ && key === 'diag' ? DIAG_TITLE[i18n.language.startsWith('en') ? 'en' : 'ru'] : t(`settings.tab.${key}`));
  const s = useSettings();
  const { config } = useSync();
  const mobile = useMediaQuery('(max-width: 62em)', true, { getInitialValueInEffect: false });
  const phone = usePhone();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  // A phone with no section asked: the list of sections (series 5). A PC — the first one, its list beside it, as before.
  const listOnly = mobile && (!params.get('tab') || (phone && params.get('tab') === 'device'));
  // An old or mistyped link opens the first tab, not an empty screen.
  const asked = params.get('tab') ?? 'business';
  // v1.70 (PC audit Р6): «Диагностика iPhone» is the iPhone's own section — not on a PC.
  const tabs = TABS.filter((x) => x.key !== (phone ? 'device' : 'diag') && (x.key !== 'team' || !!config?.cloud));
  const tab = tabs.some((x) => x.key === asked) ? asked : 'business';
  // (a section opens at its top, the list comes back where it was left — one screen, v1.164.1)
  useTabScroll(listOnly ? '' : tab, phone);
  const backup = useBackupAge();
  const [pendingTab, setPendingTab] = useState<string | null>(null);
  const openTab = (v: string) => {
    if (v === tab) return;
    if (hasUnsaved()) setPendingTab(v);
    // Tabs inside a screen are not history steps: "Back" leaves the screen, as on iPhone.
    // (the same step: «‹» still leads to the list, when it was opened from there)
    else setParams({ tab: v }, { replace: true, state: location.state });
  };
  if (!s) return <PageSkeleton />;
  if (listOnly)
    return (
      <>
        <PageHeader back={phone ? '/' : undefined} title={t('nav.settings')} />
        {/* v1.156 (№31): what stood on «Ещё» — the garage, the notifications, this device; then the garage's rules, section by section. */}
        {phone && (
          <>
            <GarageCard s={s} />
            <SetupChecklist s={s} compact />
            <OwnScreenRows />
            <PhoneDeviceRows />
            <div className="group-title settings-group">{t('settings.tab.business')}</div>
          </>
        )}
        <List>
          {(phone ? tabs.filter((x) => x.key !== 'business') : tabs).map((x) => (
            <ListRow
              key={x.key}
              left={
                <span className="row-icon" style={{ background: `var(--mantine-color-${x.key === 'data' && backup.due ? 'orange' : x.color}-6)` }}>
                  <x.icon size={19} stroke={2} />
                </span>
              }
              title={tabLabel(x.key)}
              subtitle={x.key === 'data' ? (backup.at ? t('settings.lastBackup', { date: formatDateTime(backup.at) }) : t('backupReminder.never')) : undefined}
              chevron
              data-route={`/settings?tab=${x.key}`}
              // A step of its own (the iPhone's way): «Назад» comes back to this list (ui/stack.tsx, `inner`).
              onClick={() => navigate(`/settings?tab=${x.key}`, { state: { inner: true } })}
            />
          ))}
        </List>
        {phone && <AppVersion />}
      </>
    );
  const content = (
    <div key={tab} className="fade-enter tab-panel">
      {tab === 'business' && <BusinessTab s={s} />}
      {tab === 'rules' && <RulesTab s={s} />}
      {tab === 'texts' && <TextsTab s={s} />}
      {tab === 'team' && <TeamTab />}
      {tab === 'staff' && <StaffTab />}
      {tab === 'prices' && <PricesTab />}
      {tab === 'labour' && <LabourTab s={s} />}
      {tab === 'lists' && <ListsTab s={s} onOpenPrices={() => openTab('prices')} />}
      {tab === 'services' && <ServicesTab />}
      {tab === 'categories' && <CategoriesTab />}
      {tab === 'data' && <DataTab />}
      {tab === 'device' && <DeskDeviceTab />}
      {tab === 'diag' && DiagSection && (
        <Suspense fallback={<PageSkeleton />}>
          <DiagSection />
        </Suspense>
      )}
      <ConfirmModal
        opened={!!pendingTab}
        onClose={() => setPendingTab(null)}
        title={t('settings.leaveTitle')}
        confirmLabel={t('settings.leave')}
        color="red"
        onConfirm={async () => {
          if (pendingTab) setParams({ tab: pendingTab }, { replace: true, state: location.state });
          return true;
        }}
      >
        <Text size="sm">{t('settings.leaveText')}</Text>
      </ConfirmModal>
    </div>
  );
  return (
    <>
      {/* A phone: the section is a screen of its own (series 5), named in the head; «‹» — back to the list. */}
      <PageHeader back={phone ? '/settings' : undefined} title={mobile ? tabLabel(tab) : t('nav.settings')} />
      {mobile ? (
        content
      ) : (
        <Grid gutter="xl">
          <Grid.Col span={3}>
            {/* Sticks where it stands (П8: its offset, 10 px under its place, moved it on the pages long enough to scroll). */}
            <Box className="surface settings-menu" p={6} style={{ position: 'sticky', top: 'calc(var(--app-nav-h) + env(safe-area-inset-top, 0px) + 6px)' }}>
              {tabs.map((x) => (
                <NavLink key={x.key} component="button" active={tab === x.key} label={tabLabel(x.key)} leftSection={<x.icon size={18} />} onClick={() => openTab(x.key)} style={{ borderRadius: 10 }} />
              ))}
            </Box>
          </Grid.Col>
          <Grid.Col span={9}>{content}</Grid.Col>
        </Grid>
      )}
    </>
  );
}
