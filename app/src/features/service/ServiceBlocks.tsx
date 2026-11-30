import { IconCalendarCheck } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { formatDate } from '../../domain/dates';
import { loadServicePlan } from '../../services/regularService';
import { List, ListRow, Section } from '../../ui/components';
import { useScreenLiveQuery } from '../../ui/hooks';
import { ServiceChip, useEveryWords } from './ServicePlanPage';

/*
 * v1.16: the regular services on a car's card (its whole plan: each service, when last, how often and by what, when next) and
 * on a customer's card (its cars due — one tap to «Сервис по графику» of that customer).
 */

export function CarServiceBlock({ vehicleId }: { vehicleId: string }) {
  const { t } = useTranslation();
  const every = useEveryWords();
  const plan = useScreenLiveQuery(() => loadServicePlan({ vehicleId }), [vehicleId], 0, 300);
  const car = plan?.[0];
  if (!car) return null;
  return (
    <Section title={t('service.plan')}>
      <List>
        {car.plan.map((d) => (
          <ListRow
            key={d.key}
            title={<span data-service-row={d.key}>{t(`service.kind.${d.key}`)}</span>}
            subtitle={`${t('service.last', { date: formatDate(d.lastAt.slice(0, 10)) })} · ${every(d)}`}
            below={
              <span className="service-chips">
                <ServiceChip bare d={{ ...d, told: car.due.find((x) => x.key === d.key)?.told }} />
              </span>
            }
          />
        ))}
      </List>
    </Section>
  );
}

export function CustomerServiceBlock({ customerId }: { customerId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const cars = useScreenLiveQuery(() => loadServicePlan({ customerId }), [customerId], 0, 300);
  const due = (cars ?? []).filter((c) => !c.hereJob && c.due.length);
  if (!due.length) return null;
  const services = [...new Set(due.flatMap((c) => c.due.map((d) => d.key)))];
  return (
    <List>
      <ListRow
        data-route={`/service?customer=${customerId}`}
        onClick={() => navigate(`/service?customer=${customerId}`)}
        chevron
        left={
          <span className="row-icon" style={{ background: 'var(--mantine-color-teal-6)' }} aria-hidden>
            <IconCalendarCheck size={18} stroke={2} />
          </span>
        }
        title={`${t('service.title')} · ${t('service.cars', { count: due.length })}`}
        subtitle={services.map((k) => t(`service.kind.${k}`)).join(', ')}
      />
    </List>
  );
}
