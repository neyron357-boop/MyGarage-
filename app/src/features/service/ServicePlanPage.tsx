import { Button, Group, Stack } from '@mantine/core';
import { IconBrandWhatsapp, IconCalendarCheck, IconTool } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { dubaiDate, formatDate } from '../../domain/dates';
import { nextByCustomer, type ServiceDue } from '../../domain/regularService';
import type { Customer } from '../../domain/types';
import { askAllServiceNotices, askServiceNotice, loadServicePlan, markServiceTold, noticeTo, serviceNoticeText, type CarService } from '../../services/regularService';
import { getSettings } from '../../services/settings';
import { waCan } from '../../services/whatsapp';
import { EmptyState, List, ListRow, PageHeader, PageSkeleton, PlateText } from '../../ui/components';

import { haptic } from '../../ui/haptics';
import { useAction, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { SendDialog, type SendRequest } from '../../ui/SendDialog';

/*
 * «Сервис по графику» (v1.16, the owner: «в приложении я должен увидеть, чтобы я мог отправить уведомление о таком-то
 * автомобиле, что скоро нужно заменить масло или колодки… сообщать компании, чтобы привезли автомобиль для сервиса»): the cars
 * whose regular services are due within the week or past, by customer — a company's cars together, each with what it is due
 * for and when (its own way, its company's, the usual); «Сообщить» — one message to the customer for all its cars due
 * (its company group, else its WhatsApp), seen first in «Проверить и отправить». «Все машины» — every car's plan.
 * `?customer=` — one customer (from «Сегодня», from its card).
 */

/** A service of a car in a few words: what, and when — past by so many days, in so many, or by its day. */
export function useDueWords() {
  const { t } = useTranslation();
  return (d: ServiceDue) =>
    // (a check-up is never «overdue»: nobody promised it)
    d.key === 'check' && d.daysLeft <= 0
      ? t('service.invite')
      : d.daysLeft < 0
      ? t('service.overdue', { count: -d.daysLeft })
      : d.daysLeft === 0
        ? t('service.today')
        : d.daysLeft === 1
          ? t('service.tomorrow')
          : d.state === 'soon'
            ? t('service.inDays', { count: d.daysLeft })
            : // Another year — with it (К6: «к 30/11» read as gone).
              t('service.on', { date: d.dueAt.slice(0, 4) === dubaiDate().slice(0, 4) ? formatDate(d.dueAt.slice(0, 10)).slice(0, 5) : formatDate(d.dueAt.slice(0, 10)) });
}

/** How often, and by what: «раз в 3 мес. · по истории машины», «обычный срок — раз в год». */
export function useEveryWords() {
  const { t } = useTranslation();
  return (d: ServiceDue) => {
    const months = Math.round(d.every / 30.4);
    const often = d.every < 60 ? t('service.everyDays', { count: d.every }) : months % 12 === 0 ? t('service.everyYears', { count: months / 12 }) : months === 1 ? t('service.everyMonth') : t('service.everyMonths', { count: months });
    // «раз в год · обычно» did not say what is usual (v1.69, PC audit К4).
    return d.by === 'usual' ? t('service.usualEvery', { often }) : [often, t(`service.by.${d.by}`)].join(' · ');
  };
}

/** A service as a chip: its name and when (`bare` — when only: its name is said beside it), coloured by how close (past — red, this week — orange). */
export function ServiceChip({ d, bare }: { d: ServiceDue & { told?: boolean }; bare?: boolean }) {
  const { t } = useTranslation();
  const when = useDueWords();
  const every = useEveryWords();
  return (
    <span className="service-chip" data-state={d.key === 'check' && d.state === 'due' ? 'soon' : d.state} data-told={d.told || undefined} data-service={d.key} title={every(d)}>
      {bare ? when(d) : `${t(`service.kind.${d.key}`)} · ${when(d)}`}
    </span>
  );
}

/** «Дальше» shows this many; the rest — behind one line. */
const NEXT_ROWS = 15;

export function ServicePlanPage() {
  const { t } = useTranslation();
  const when = useDueWords();
  const phone = usePhone();
  const navigate = useNavigate();
  const { run } = useAction();
  const [params] = useSearchParams();
  const only = params.get('customer') ?? '';
  const all = !!params.get('all');
  const [mode, setMode] = useState<'due' | 'all'>(all ? 'all' : 'due');
  // (a customer's cars opened from «Дальше»: the same page, another address)
  useEffect(() => setMode(all ? 'all' : 'due'), [all, only]);
  const [allNext, setAllNext] = useState(false);
  const cars = useScreenLiveQuery(() => loadServicePlan(only ? { customerId: only } : {}), [only]);
  const [send, setSend] = useState<{ customer: Customer; request: SendRequest; ids: string[] } | null>(null);
  if (!cars) return <PageSkeleton />;
  const due = cars.filter((c) => !c.hereJob && c.due.length);
  const shown = mode === 'due' ? due : cars;
  // v1.169 (№14): everybody else, by the nearest day
  const next = mode === 'due' && !only ? nextByCustomer(cars) : [];
  const groups = new Map<string, CarService[]>();
  for (const c of shown) groups.set(c.customer.id, [...(groups.get(c.customer.id) ?? []), c]);
  // The customers with the most cars due first (a company's fleet), then by the earliest due.
  const order = [...groups.entries()].sort((a, b) => b[1].filter((c) => c.due.length).length - a[1].filter((c) => c.due.length).length || (a[1][0].due[0]?.dueAt ?? '~').localeCompare(b[1][0].due[0]?.dueAt ?? '~'));
  const untoldOf = (list: CarService[]) => list.filter((c) => !c.hereJob && c.due.some((d) => !d.told));
  const tellable = order.filter(([, list]) => untoldOf(list).length && noticeTo(list[0].customer)).length;
  const nameOf = (c: Customer) => ((c.type === 'company' && c.companyName) || c.name || '').trim() || t('customer.noName');

  /** The customer's message for its cars due: to «Проверить и отправить» (the server's WhatsApp), else the phone's own. */
  const tell = (customer: Customer, list: CarService[]) =>
    run(async () => {
      const ids = untoldOf(list).map((c) => c.vehicle.id);
      if (!ids.length) return;
      haptic('light');
      if (waCan()) {
        await askServiceNotice(customer.id, ids);
        return;
      }
      const settings = await getSettings();
      const text = serviceNoticeText(customer, list.filter((c) => ids.includes(c.vehicle.id)), customer.docLanguage, settings.name ?? '');
      setSend({ customer, ids, request: { text, template: 'serviceNotice', lang: customer.docLanguage } });
    });
  const tellAll = () =>
    run(async () => {
      haptic('light');
      await askAllServiceNotices();
    });

  return (
    <>
      <PageHeader
        // On a PC the whole plan is a section of the side menu: «‹» only for one customer's (v1.20.3, design audit 01/12, П8).
        back={phone || !!only}
        title={only && cars[0] ? nameOf(cars[0].customer) : t('service.title')}
        eyebrow={only ? t('service.title') : undefined}
      />
      <Stack gap="md">
        <Group gap={8} className="chip-row" wrap="nowrap" data-service-mode>
          <button type="button" className="chip" data-active={mode === 'due'} onClick={() => setMode('due')} data-mode="due">
            {t('service.due')}
            <span className="chip-count">{due.length}</span>
          </button>
          <button type="button" className="chip" data-active={mode === 'all'} onClick={() => setMode('all')} data-mode="all">
            {t('service.all')}
            <span className="chip-count">{cars.length}</span>
          </button>
          {!only && waCan() && tellable > 1 && (
            <Button size="compact-md" radius="xl" ml="auto" leftSection={<IconBrandWhatsapp size={16} />} onClick={tellAll} data-service-tell-all>
              {t('service.tellAll', { n: tellable })}
            </Button>
          )}
        </Group>
        {!shown.length && <EmptyState icon={mode === 'due' ? IconCalendarCheck : IconTool} title={mode === 'due' ? t('service.noneDue') : t('service.none')} />}
        {order.map(([id, list]) => {
          const customer = list[0].customer;
          const left = untoldOf(list);
          const reach = noticeTo(customer);
          return (
            <div key={id} data-service-customer={id}>
              <div className="group-title service-group-head">
                <span className="service-group-name">
                  {nameOf(customer)} <span className="count">{t('service.cars', { count: list.length })}</span>
                </span>
                {mode === 'due' &&
                  (left.length ? (
                    reach || !waCan() ? (
                      <Button size="compact-md" radius="xl" variant="light" color="green" leftSection={<IconBrandWhatsapp size={16} />} onClick={() => tell(customer, list)} data-service-tell>
                        {t('service.tell', { n: left.length })}
                      </Button>
                    ) : (
                      <span className="count">{t('service.noWa')}</span>
                    )
                  ) : (
                    <span className="count">{t('service.told')}</span>
                  ))}
              </div>
              <List>
                {list.map((c) => {
                  const items = mode === 'due' ? c.due : c.plan.map((p) => ({ ...p, told: c.due.find((d) => d.key === p.key)?.told }));
                  return (
                    <ListRow
                      key={c.vehicle.id}
                      data-route={`/vehicles/${c.vehicle.id}`}
                      onClick={() => navigate(`/vehicles/${c.vehicle.id}`)}
                      title={
                        <span className="service-car">
                          <PlateText plate={c.vehicle.plate} size="xs" />
                          <span>{[c.vehicle.make, c.vehicle.model].filter(Boolean).join(' ')}</span>
                        </span>
                      }
                      subtitle={[c.driver, c.hereJob ? t('service.here') : '', mode === 'due' && c.due.every((d) => d.told) ? t('service.told') : ''].filter(Boolean).join(' · ') || undefined}
                      below={
                        <span className="service-chips">
                          {items.map((d) => (
                            <ServiceChip key={d.key} d={d} />
                          ))}
                        </span>
                      }
                      chevron
                    />
                  );
                })}
              </List>
            </div>
          );
        })}
        {next.length > 0 && (
          <div data-service-next>
            <div className="group-title">
              {t('service.next')} <span className="count">{next.length}</span>
            </div>
            <List>
              {(allNext ? next : next.slice(0, NEXT_ROWS)).map(({ car: c, next: d, cars: n }) => {
                const to = n > 1 ? `/service?customer=${c.customer.id}&all=1` : `/vehicles/${c.vehicle.id}`;
                return (
                  <ListRow
                    key={c.customer.id}
                    data-route={to}
                    onClick={() => navigate(to)}
                    title={nameOf(c.customer)}
                    subtitle={[n > 1 ? t('service.cars', { count: n }) : [c.vehicle.make, c.vehicle.model].filter(Boolean).join(' '), t(`service.kind.${d.key}`)].filter(Boolean).join(' · ')}
                    right={<span className="tnum">{when(d)}</span>}
                    chevron
                  />
                );
              })}
              {!allNext && next.length > NEXT_ROWS && (
                <ListRow title={t('service.nextMore', { count: next.length - NEXT_ROWS })} onClick={() => setAllNext(true)} />
              )}
            </List>
          </div>
        )}
      </Stack>
      {send && (
        <SendDialog
          customer={send.customer}
          request={send.request}
          onClose={() => setSend(null)}
          onSent={() => void markServiceTold(send.customer.id, send.ids)}
        />
      )}
    </>
  );
}
