import { UnstyledButton } from '@mantine/core';
import { IconCopy, IconUserPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { hasPlate } from '../../domain/plates';
import { formatPhone } from '../../domain/phone';
import type { OrderBundle } from '../../services/orders';
import { PlateText } from '../../ui/components';
import { JobStatusPill } from '../board/PlaceSheet';
import { CarCheckPill } from '../ai/CarCheck';
import { CarCover } from './CarCover';

/** Whose the car is, in one name: the company's, the person's, else their number. */
export function customerName(c: Pick<OrderBundle['customer'], 'type' | 'companyName' | 'name' | 'phone'>): string {
  return (c.type === 'company' && c.companyName ? c.companyName : c.name) || (c.phone ? formatPhone(c.phone) : '');
}

/**
 * The car on the job's own head (v1.108, the owner's notes №119–№120: «перенести превью фото авто наверх, туда, где VIN и марка, а
 * снизу во вкладках убрать… компактно, качественно, красиво… дизайн должен быть чистым»): the name of the car and the job's number
 * are in the bar; under it, once and for all the tabs — the photo (a tap — the camera or the photo, a hold — the phone's photos),
 * the job's one status, whose the car is, its plate and VIN (a tap copies it). Everything else about the car and its owner is on the
 * «Машина» tab (CarTab.tsx).
 */
export function JobHead({ b, vin, open, onCopyVin, onCustomer, onPlate }: { b: OrderBundle; vin?: string; open: boolean; onCopyVin: () => void; onCustomer: () => void; onPlate: () => void }) {
  const { t } = useTranslation();
  const who = customerName(b.customer);
  return (
    <section className="job-head" data-job-head>
      <CarCover order={b.order} make={b.vehicle.make} model={b.vehicle.model} hideEmpty={!open} thumb />
      <div className="job-head-body">
        <JobStatusPill b={b} />
        {who ? (
          <UnstyledButton className="job-head-who" onClick={onCustomer} data-job-customer>
            <span className="job-head-name">{who}</span>
          </UnstyledButton>
        ) : open ? (
          <UnstyledButton className="job-head-who" data-empty onClick={onCustomer} data-add-client>
            <IconUserPlus size={17} stroke={2} aria-hidden />
            <span>{t('job.addClient')}</span>
          </UnstyledButton>
        ) : null}
        <div className="job-head-ids">
          {hasPlate(b.vehicle.plate) ? (
            <PlateText plate={b.vehicle.plate} size="xs" />
          ) : (
            <UnstyledButton onClick={onPlate} aria-label={t('vehicle.addPlate')} data-add-plate>
              <PlateText plate={b.vehicle.plate} size="xs" />
            </UnstyledButton>
          )}
          {vin && (
            <button type="button" className="vin-line job-head-vin" onClick={onCopyVin} aria-label={`${t('job.copyVin')} ${vin}`} data-vin-copy>
              {/* Not enough room — its end is what tells one car from another: the start gives way («…E720123456»). */}
              <span className="vin-line-text">
                <bdi>{vin}</bdi>
              </span>
              <IconCopy size={14} stroke={2} aria-hidden />
            </button>
          )}
        </div>
      </div>
      {/* The photo and the VIN say different cars (v0.89): the person chooses. */}
      <CarCheckPill vehicle={b.vehicle} />
    </section>
  );
}
