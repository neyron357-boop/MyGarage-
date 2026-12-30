import { waAutoOf, type WaTarget } from '../../domain/waAuto';
import { getSettings } from '../../services/settings';
import { useCalmQuery } from '../../ui/calmQuery';

/** The owner's chat as the settings have it now: picked in one sheet, the one under it knows it at once (v1.142). */
export const useOwnerChat = (): WaTarget | undefined => useCalmQuery(['settings'], async () => waAutoOf((await getSettings()).waAuto).boss.to, [], 0);
