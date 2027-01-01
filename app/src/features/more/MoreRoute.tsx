import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageSkeleton } from '../../ui/components';
import { usePhone } from '../../ui/hooks';
import { hintNavigation } from '../../ui/stack';

/**
 * The address of «Ещё» from before v1.156 (a link, a history entry): on a phone — the board with its menu open, on a PC (its sections are
 * in the side menu) — what was only there: «Настройки → Это устройство».
 */
export function MoreRoute() {
  const phone = usePhone();
  const navigate = useNavigate();
  useEffect(() => {
    if (phone) hintNavigation('tab');
    navigate(phone ? '/?more=1' : '/settings?tab=device', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <PageSkeleton />;
}
