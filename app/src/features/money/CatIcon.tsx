import {
  IconAlertTriangle,
  IconBolt,
  IconBucket,
  IconBuildingStore,
  IconDots,
  IconDroplet,
  IconFileText,
  IconGasStation,
  IconPackage,
  IconParking,
  IconPhone,
  IconShirt,
  IconSpeakerphone,
  IconTag,
  IconTool,
  IconToolsKitchen2,
  IconTruck,
  IconTruckDelivery,
  IconUserDollar,
  IconUsers,
  IconWash,
  type Icon,
} from '@tabler/icons-react';
import { catPicture, type CatPicture } from '../../domain/expenseCats';
import type { ExpenseCategory } from '../../domain/types';

/* An expense's category as a symbol (v1.147, №13 вариант 2): what it is drawn as — domain/expenseCats.ts `catPicture`. */
const PICTURES: Record<CatPicture, Icon> = {
  parts: IconPackage,
  consumables: IconDroplet,
  rent: IconBuildingStore,
  utilities: IconBolt,
  salaries: IconUsers,
  tools: IconTool,
  marketing: IconSpeakerphone,
  incidents: IconAlertTriangle,
  subcontract: IconTruckDelivery,
  debts: IconUserDollar,
  other: IconDots,
  fuel: IconGasStation,
  road: IconTruck,
  wash: IconWash,
  food: IconToolsKitchen2,
  drink: IconBucket,
  clothes: IconShirt,
  paper: IconFileText,
  phone: IconPhone,
  parking: IconParking,
  none: IconTag,
};

export function CatIcon({ category, size = 20 }: { category: Pick<ExpenseCategory, 'code' | 'nameRu' | 'nameEn'>; size?: number }) {
  const I = PICTURES[catPicture(category)];
  return <I size={size} stroke={2} aria-hidden />;
}
