import { Button, Group, Modal, Stack, Textarea } from '@mantine/core';
import { IconBrandWhatsapp, IconCheck, IconCopy, IconShare } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { mediaBlob } from '../../services/media';
import { mechanicTask } from '../../services/mechanicTask';
import { whatsappUrl } from '../../services/messages';
import type { OrderBundle } from '../../services/orders';
import { copyText } from '../../ui/clipboard';
import { haptic } from '../../ui/haptics';

/**
 * The job for a mechanic in one message: the text (editable), then WhatsApp to the job's mechanic, the
 * share sheet with the photos, or a copy.
 */
export function MechanicSheet({ b, opened, onClose }: { b: OrderBundle; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const staff = useLiveQuery(() => db.employees.toArray(), []) ?? [];
  const task = mechanicTask(b, staff);
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  useEffect(() => {
    if (!opened) return;
    setText(task.text);
    setCopied(false);
    let alive = true;
    void Promise.all(task.photos.map(async (id, n) => {
      const blob = await mediaBlob(id);
      return blob ? new File([blob], `photo-${n + 1}.jpg`, { type: blob.type || 'image/jpeg' }) : undefined;
    })).then((l) => alive && setFiles(l.filter((f): f is File => !!f)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  // A WhatsApp button for each mechanic of the job with a phone.
  const reachable = task.to.filter((e) => e.phone);
  const shareable = typeof navigator.share === 'function';
  const share = () => {
    const data: ShareData = files.length && navigator.canShare?.({ files }) ? { files, text } : { text };
    navigator.share(data).catch(() => undefined);
  };
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={task.to.length ? t(task.to.length > 1 ? 'mechanic.titleToMany' : 'mechanic.titleTo', { name: task.to.map((e) => e.name).join(', ') }) : t('mechanic.title')}
    >
      <Stack gap="md">
        <Textarea aria-label={t('mechanic.title')} autosize minRows={5} maxRows={14} value={text} onChange={(e) => setText(e.currentTarget.value)} styles={{ input: { fontSize: 15, lineHeight: 1.45 } }} />
        {reachable.map((e) => (
          <Button key={e.id} fullWidth size="md" color="green" component="a" href={whatsappUrl(e.phone!, text)} target="_blank" rel="noopener" leftSection={<IconBrandWhatsapp size={20} />} onClick={() => haptic('light')}>
            WhatsApp · {e.name}
          </Button>
        ))}
        <Group grow gap="xs">
          {shareable && (
            <Button variant={reachable.length ? 'default' : 'filled'} leftSection={<IconShare size={18} />} onClick={share}>
              {files.length ? t('mechanic.shareN', { n: files.length }) : t('common.share')}
            </Button>
          )}
          <Button
            variant="default"
            leftSection={copied ? <IconCheck size={18} /> : <IconCopy size={18} />}
            onClick={async () => {
              const ok = await copyText(text);
              setCopied(ok);
              if (ok) haptic('selection');
            }}
          >
            {copied ? t('common.copied') : t('common.copy')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
