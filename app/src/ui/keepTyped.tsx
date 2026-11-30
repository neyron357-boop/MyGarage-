import { Text } from '@mantine/core';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmModal } from './components';

/**
 * A money sheet with something typed in is not lost to a stray tap (v1.18.3, stress audit 30/11, Д11 / Ж1: a tap beside
 * the sheet, a swipe down or «Назад» closed it — the sum, the note, the signature gone; on a PC a click beside the window).
 * While `dirty`: a click outside does nothing (`outside` for `closeOnClickOutside`), and every other way of closing — ×, a
 * swipe, «Назад», Escape — asks «Закрыть без сохранения?» first (`ask` — the question, rendered by the sheet). Saving
 * closes through the sheet's own `onClose`, not through `close`.
 */
export function useKeepTyped(dirty: boolean, onClose: () => void): { close: () => void; outside: boolean; ask: ReactNode } {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const close = useCallback(() => (dirty ? setAsking(true) : onClose()), [dirty, onClose]);
  const ask = (
    <ConfirmModal
      opened={asking}
      onClose={() => setAsking(false)}
      title={t('keep.title')}
      confirmLabel={t('keep.close')}
      color="red"
      onConfirm={async () => {
        setAsking(false);
        onClose();
        return true;
      }}
    >
      <Text size="sm" c="dimmed">
        {t('keep.body')}
      </Text>
    </ConfirmModal>
  );
  return { close, outside: !dirty, ask };
}
