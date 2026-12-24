import { Button, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCopy } from '@tabler/icons-react';
import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { camButtonApp, camButtonOn, camButtonSignal, setCamButton, subscribeCamButton } from '../../services/camButton';
import { copyText } from '../../ui/clipboard';
import { List, ListRow } from '../../ui/components';
import { haptic } from '../../ui/haptics';

export const useCamButton = () => useSyncExternalStore(subscribeCamButton, camButtonOn);

/**
 * The camera from the iPhone's Lock Screen (v1.121, services/camButton.ts): the two steps of the shortcut, named as Apple's «Команды»
 * names them, each with its address to copy. The first copied — the button is on.
 */
export function CamButtonSheet({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const on = useCamButton();
  const copy = async (text: string) => {
    haptic('light');
    if (await copyText(text)) notifications.show({ message: t('common.copied') });
  };
  const step = (n: number, title: string, address: () => string, mark: string) => (
    <ListRow
      left={<span className="row-icon tnum" style={{ background: 'var(--mantine-color-gray-6)', color: '#fff', fontWeight: 600 }}>{n}</span>}
      title={<span data-cam-step={mark}>{title}</span>}
      right={<IconCopy size={20} stroke={1.9} aria-label={t('common.copy')} />}
      onClick={() => void copy(address())}
    />
  );
  return (
    <Modal opened={opened} onClose={onClose} title={t('camButton.sheet')}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {t('camButton.where')}
        </Text>
        <List>
          {step(1, t('camButton.signal'), camButtonSignal, 'signal')}
          {step(2, t('camButton.open'), camButtonApp, 'open')}
        </List>
        {on && (
          <Button variant="subtle" color="gray" onClick={() => (haptic('selection'), setCamButton(false))} data-cam-off>
            {t('camButton.off')}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}
