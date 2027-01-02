import { Button, Input, Stack, TextInput } from '@mantine/core';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { COUNTRIES, phoneStart, phoneTyped, type Country } from '../../domain/countries';
import { garageNamed } from '../../product';
import { createGarage, firstStep, firstStepAtStart } from '../../services/firstStart';
import { useSync } from '../../services/sync/config';
import { Logo } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { PairSheet } from '../settings/ServerCard';
import './start.css';

/**
 * The first step stands in place of the app. Settings stay open by it: the server, a copy, the demo are there. Connected from it, it stays
 * until the server's first answer — gone if the garage has a name there or the answer does not come, asked if it has none.
 */
export function useGarageStep(): 'ask' | 'wait' | undefined {
  const { config, state } = useSync();
  const { pathname } = useLocation();
  const now = useLiveQuery(async () => ({ step: await firstStep() }), [!!config, !!state.refill, !!state.part, !!state.replacing, state.lastAt]);
  const step = now ? now.step : firstStepAtStart() ? 'ask' : undefined;
  const stood = useRef(false);
  const shown = step === 'ask' || (step === 'wait' && stood.current && !state.lastError) ? step : undefined;
  useEffect(() => {
    stood.current = !!shown;
  }, [shown]);
  return pathname === '/settings' ? undefined : shown;
}

/**
 * «Мастерская» — a new garage says its name, country and phone, nothing else. A second device of a garage connects from here to its
 * server and makes none; a copy or the demo — in «Настройки → Данные».
 */
export function GarageStep({ wait }: { wait: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { config } = useSync();
  const { run, busy } = useAction({ exclusive: true });
  const [name, setName] = useState('');
  const [country, setCountry] = useState<Country>();
  const [phone, setPhone] = useState('');
  const [pairing, setPairing] = useState(false);
  const ready = garageNamed(name) && !!country;
  return (
    <main className="garage-step" data-garage-step>
      <form
        className="garage-step-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !wait) void run(async () => (await createGarage({ name, country, phone }), haptic('success')));
        }}
      >
        <Logo size={44} />
        <h1>{t('start.title')}</h1>
        <Stack gap="lg">
          <TextInput label={t('start.name')} placeholder={t('start.namePlaceholder')} value={name} onChange={(e) => setName(e.currentTarget.value)} autoComplete="organization" enterKeyHint="next" data-start-name />
          <div>
            <Input.Label component="div" id="start-country">
              {t('start.country')}
            </Input.Label>
            <div className="garage-step-countries" role="radiogroup" aria-labelledby="start-country">
              {COUNTRIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={country === c}
                  className="chip"
                  data-active={country === c}
                  data-start-country={c}
                  onClick={() => {
                    haptic('selection');
                    setCountry(c);
                    setPhone((p) => phoneStart(p, c));
                  }}
                >
                  {t(`start.countries.${c}`)}
                </button>
              ))}
            </div>
          </div>
          <TextInput
            label={t('start.phone')}
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.currentTarget.value)}
            // After the code, however the field was come to (a Tab would select the code, the next digit replace it).
            onFocus={(e) => {
              const field = e.currentTarget;
              requestAnimationFrame(() => !phoneTyped(field.value) && field.setSelectionRange(field.value.length, field.value.length));
            }}
            autoComplete="tel"
            data-start-phone
          />
          <Button type="submit" size="lg" loading={busy || wait} disabled={!ready} data-start-go>
            {t('start.go')}
          </Button>
        </Stack>
      </form>
      <div className="garage-step-other">
        {!config && (
          <Button variant="subtle" onClick={() => setPairing(true)} data-start-connect>
            {t('start.connect')}
          </Button>
        )}
        <Button variant="subtle" onClick={() => navigate('/settings?tab=data')} data-start-data>
          {t('start.data')}
        </Button>
      </div>
      <LazySheet opened={pairing}>{(o) => <PairSheet opened={o} onClose={() => setPairing(false)} />}</LazySheet>
    </main>
  );
}
