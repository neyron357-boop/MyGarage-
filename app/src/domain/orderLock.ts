import type { Order } from './types';

/*
 * A job locked against changes (v1.93, the owner: «реализовать настоящую блокировку заказа 🔒… защищать закупочные цены, цены
 * продажи, количество, названия позиций, налоги и скидки, добавление и удаление позиций… просмотр, копирование и отправка
 * документов остаются доступными; редактирование — только после осознанной разблокировки»). Locked — its lines, prices, quantities,
 * VAT, discounts, groups and day are not changed on any device; it is still seen, copied, its documents sent and money taken.
 */
export const orderLocked = (order: Pick<Order, 'locked'> | undefined): boolean => !!order?.locked;
