import { Button, Group, Text } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { retrySend } from '../../services/waAuto';
import { dropOutbox } from '../../services/waOutbox';
import { forgetMark, useNotGone } from '../../services/waSentMarks';
import { useAction } from '../../ui/hooks';

/**
 * The job's WhatsApp messages the garage's server could not send (v1.18.7, stress audit 30/11, Е2): in red, with why;
 * «Повторить» asks the server again (a failed key is queued anew), × takes it off. Seen only in «Автоматизация» before —
 * while the job said «отправлено».
 */
export function NotGoneRows({ orderId }: { orderId?: string }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const list = useNotGone(orderId);
  if (!list.length) return null;
  return (
    <>
      {list.map((m) => (
        <Group key={m.item.key} gap="xs" wrap="nowrap" mt="sm" className="wa-not-gone" data-wa-not-gone={m.item.key}>
          <IconAlertTriangle size={18} color="var(--mantine-color-red-6)" style={{ flexShrink: 0 }} aria-hidden />
          <Text size="sm" c="red.7" fw={600} style={{ flex: 1, minWidth: 0 }} lineClamp={2}>
            {t('wa.notGone', { what: m.item.title || m.item.chat || m.item.phone || '', why: m.failed === 'dropped' ? t('wa.auto.state.dropped') : m.failed })}
          </Text>
          <Button size="compact-md" variant="light" color="red" loading={busy} onClick={() => void run(() => retrySend(m.item.key))} style={{ flexShrink: 0 }} data-wa-retry>
            {t('wa.retry')}
          </Button>
          <Button
            size="compact-md"
            variant="subtle"
            color="gray"
            aria-label={t('wa.confirm.drop')}
            onClick={() =>
              void run(async () => {
                forgetMark(m.item.key);
                await dropOutbox(m.item.key).catch(() => undefined);
              })
            }
            style={{ flexShrink: 0 }}
          >
            ×
          </Button>
        </Group>
      ))}
    </>
  );
}
