import { Button, Modal, Stack, TextInput } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { garageNamed } from '../../product';
import { nameGarage } from '../../services/firstStart';
import { setGarageAsk } from '../../ui/garageAsk';
import { useAction } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';

/** «Название мастерской» — asked when a paper needs it (ui/garageAsk.ts); the paper goes on once it is kept. */
export function GarageNameAsk() {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const [opened, setOpened] = useState(false);
  const [name, setName] = useState('');
  const answer = useRef<((named: boolean) => void) | null>(null);
  useEffect(() => {
    setGarageAsk((done) => {
      answer.current?.(false);
      answer.current = done;
      setName('');
      setOpened(true);
    });
    return () => setGarageAsk(undefined);
  }, []);
  const end = (named: boolean) => {
    setOpened(false);
    answer.current?.(named);
    answer.current = null;
  };
  return (
    <LazySheet opened={opened}>
      {(o) => (
        <Modal opened={o} onClose={() => end(false)} title={t('start.askName')}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (garageNamed(name)) void run(async () => (await nameGarage(name), end(true)));
            }}
          >
            <Stack gap="md">
              <TextInput aria-label={t('start.askName')} placeholder={t('start.namePlaceholder')} value={name} onChange={(e) => setName(e.currentTarget.value)} autoComplete="organization" data-autofocus data-garage-ask />
              <Button type="submit" size="lg" loading={busy} disabled={!garageNamed(name)}>
                {t('common.save')}
              </Button>
            </Stack>
          </form>
        </Modal>
      )}
    </LazySheet>
  );
}
