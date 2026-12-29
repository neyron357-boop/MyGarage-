import { startWaReplies } from './waAsk';
import { startAskTurns } from './askTurns';
import { startBuyWatch } from './buyOk';
import { startWorkNotes } from './workNotes';
import { startGroupPhotos } from './groupPhotos';
import { startClientNotes } from './clientNotes';
import { startTodoWatch } from './todoWatch';
import { startCustomerWaiting } from './customerWaiting';
import { startChatStudy } from './chatStudy';
import { fillPriceBook } from './priceBook';
import { startWaAuto } from './waAuto';
import { startWaOutbox } from './waOutbox';
import { startSentMarks } from './waSentMarks';
import { startWaRequests } from './waRequest';
import { startPlaceAsk } from './placeAsk';
import { startDailySummary } from './dailySummary';
import { startRemindSelf } from './remindSelf';
import { startNewsWatch } from './newsWatch';
import { startStockNews } from './stockNews';

/** The garage's WhatsApp by itself (v0.79), started once with the app: the reports heard, the outbox kept, the answers read. */
export function startWaAutomation() {
  startWaAuto();
  startWaOutbox();
  // v1.18.7: what a message means — written when the server says it went.
  startSentMarks();
  // v1.111: a part the customer refuses on the job — its order to a shop not gone yet is stopped.
  startBuyWatch();
  // Who a chat is (v0.86), and what the garage's requests in it came to, its makes (v0.91) — all chats once, then as they speak.
  startChatStudy();
  // The prices the suppliers said before the price book (v0.91.7) — into it, once.
  void fillPriceBook().catch(() => undefined);
  // A customer's request made a job of «Заявки» (v0.90, #69) — on the main device.
  startWaRequests();
  startPlaceAsk();
  // The owner's summary of the day in the evening (audit 27/11) — on the main device, through «Проверить и отправить».
  startDailySummary();
  // v1.124: the customers' reminders put on «Авто».
  startRemindSelf();
  // v0.97: what happened, told at once — a customer's answer to the quote, a payment's proof (services/newsWatch.ts).
  startNewsWatch();
  // v1.24: a job needs a part the garage's own stock has — told (services/stockNews.ts).
  startStockNews();
}
export function startWaAsk() {
  startWaReplies();
  // v1.10: the suppliers asked in turn — each next one when the one before had its time
  startAskTurns();
  // v1.12: the work group's talk into the jobs' notes (the garage's own too)
  startWorkNotes();
  // v1.80 (notes #57, #58): the work group's oil photos and the wash's prices — onto the cars' jobs
  startGroupPhotos();
  // v1.14: the customers' chats — what matters in them into their jobs' notes
  startClientNotes();
  // v1.49 (AI audit Н11): a customer's question nobody answered — a thing of «Сегодня»
  startCustomerWaiting();
  // v1.64: the day's things to do — what any chat (work or personal) asks of the manager or they promised
  startTodoWatch();
}
