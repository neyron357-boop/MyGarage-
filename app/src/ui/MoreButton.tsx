import { ActionIcon } from '@mantine/core';
import { IconMenu2 } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

/**
 * «Ещё» (v1.108, the owner's note №109: «перенести этот модуль отсюда наверх экрана, в правую часть; оставить только дашборд,
 * заказы, ватсап»): the last button of the bar on each of the tab bar's own screens — in the bottom bar it took a tab's place. A
 * phone's: a PC has all of it in its side menu.
 */
export function MoreButton() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <ActionIcon variant="default" size={40} radius="xl" aria-label={t('nav.more')} data-route="/more" onClick={() => navigate('/more')} data-more>
      <IconMenu2 size={21} stroke={2} aria-hidden />
    </ActionIcon>
  );
}
