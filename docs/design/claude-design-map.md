# Экран на холсте → файл кода

Собрано `app/e2e/design/codemap.cjs`. Пути — от `app/src/`. Имя в кавычках — имя доски на холсте (`<имя>.dc.html`).

# MyGarage · Телефон: доска и заказ

## Доска и приёмка

**Доска**

- `Main` Доска — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-scrolled` Доска · прокручена — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`, `ui/components.tsx`
- `phone-board-large` Доска · крупно — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-view` Вид доски — `features/board/BoardViewSheet.tsx`
- `phone-board-queue` Очередь машин — `features/board/QueueSheet.tsx`
- `phone-board-tab-empty` Доска · вкладка пуста — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-empty` Доска · пусто — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`

**Машина на доске**

- `phone-board-menu` Меню машины · удержание — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-swipe-archive` Машина влево — в архив — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-swipe-whatsapp` Свайп вправо — WhatsApp — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-undo` Убрана в архив · «Отменить» — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`, `ui/components.tsx`
- `phone-board-pick` Выбор нескольких машин — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-hold` «Стоит» для выбранных — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-delete` Удалить заказ — `features/orders/DeleteJob.tsx`
- `phone-board-delete-papers` Удалить заказ с документами — `features/orders/DeleteJob.tsx`

**Списки доски**

- `phone-board-me` Доска · Мне — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-client` Доска · Клиент — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-supplier` Доска · Поставщик — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-mech` Доска · Механики — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-away` Доска · Машины нет — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-debts` Доска · Долги — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`, `features/money/Debts.tsx`
- `phone-board-archive` Доска · Архив — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`
- `phone-board-customer` Доска · машины клиента — `features/board/BoardPage.tsx`, `features/board/JobRow.tsx`

**Поиск**

- `phone-search` Поиск — `features/search/SearchPage.tsx`
- `phone-search-results` Поиск · найдено — `features/search/SearchPage.tsx`
- `phone-search-car` Поиск · машина и её визиты — `features/search/SearchPage.tsx`
- `phone-search-number` Поиск · номер детали — `features/search/SearchPage.tsx`
- `phone-board-find` Поиск на доске — `features/board/BoardPage.tsx`, `features/search/SearchPage.tsx`
- `phone-board-find-none` Поиск · ничего нет — `features/search/SearchPage.tsx`

**«＋» и камера**

- `phone-plus` «＋» · удержание — `features/quick/QuickActions.tsx`
- `phone-camera` Камера · ищет номер — `features/quick/QuickActions.tsx`, `features/quick/SnapCamera.tsx`, `features/quick/PlateScan.tsx`
- `phone-camera-plate` Камера · номер прочитан — `features/quick/SnapCamera.tsx`, `features/quick/PlateScan.tsx`
- `phone-camera-denied` Камера · нет доступа — `features/quick/SnapCamera.tsx`, `ui/camera.ts`
- `phone-camera-receipt` Камера · чек расхода — `features/quick/SnapCamera.tsx`
- `phone-receipt-reading` Чек читается — `features/quick/QuickActions.tsx`, `services/receipts.ts`
- `phone-receipt-done` Чек записан расходом — `features/money/MoneyEntry.tsx`, `features/parts/ShelfIntake.tsx`

**Новый заказ**

- `phone-new-order` Новый заказ — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-photo` Новый заказ · по фото — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-check` Новый заказ · проверьте номер — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-reading` Новый заказ · номер читается — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-car` Новый заказ · марка, VIN, жалоба — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-clash` Новый заказ · фото или VIN — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-noplate` Новый заказ · без номера — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-draft` Новый заказ · продолжить набранное — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`

**Новый заказ · кто приехал и когда**

- `phone-new-order-known` Новый заказ · машина из базы — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-inwork` Новый заказ · уже в работе — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-number` Новый заказ · номер без кода — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-phone` Новый заказ · чей телефон — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-name` Новый заказ · клиенты по имени — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-company` Новый заказ · машины компании — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-time` Запись · день и время — `ui/DateFields.tsx`
- `phone-new-order-later` Новый заказ · запись на время — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`
- `phone-new-order-day` Новый заказ · прошлым днём — `features/orders/NewOrderPage.tsx`, `features/orders/PlateBlock.tsx`

**Номер, VIN, пробег**

- `phone-plate-read` Номер по фото машины — `features/job/PlateRead.tsx`
- `phone-plate-taken` Номер у другой машины — `features/job/PlateRead.tsx`
- `phone-vin-read` VIN · проверить прочитанное — `features/job/VinRead.tsx`
- `phone-odometer` Пробег по фото — `features/job/Odometer.tsx`
- `phone-odometer-empty` Пробег · вписать — `features/job/Odometer.tsx`

**Сообщения на доске**

- `phone-ai-notice` ИИ завёл заказ из чата — `features/ai/AiNotices.tsx`
- `phone-update-bar` Вышла новая версия — `ui/pwa.tsx`
- `phone-loading` Экран загружается — `ui/components.tsx`

## Заказ

**Заказ**

- `phone-job` Заказ в работе — `features/job/JobPage.tsx`
- `phone-job-car` Вкладка «Машина» — `features/job/CarTab.tsx`
- `phone-job-notes` Вкладка «История» — `features/job/HistoryFeed.tsx`, `features/job/Notes.tsx`
- `phone-job-expenses` Вкладка «Расходы» — `features/job/JobMoney.tsx`
- `phone-job-expenses-empty` Расходов ещё нет — `features/job/JobMoney.tsx`
- `phone-job-actions` Лист «Действия» — `features/job/JobActions.tsx`
- `phone-job-actions-closed` «Действия» закрытого заказа — `features/job/JobActions.tsx`
- `phone-job-status` Чей ход — «Стоит» и причина — `features/board/PlaceSheet.tsx`
- `phone-job-hold` Заказ стоит — ждём деталь — `features/job/JobPage.tsx`
- `phone-job-quick` «＋» удержать — быстрые действия — `features/job/JobPage.tsx`

**Путь заказа**

- `phone-job-booked` Запись — ждём машину — `features/job/JobPage.tsx`
- `phone-job-look` Осмотр — позиций нет — `features/job/JobPage.tsx`
- `phone-job-price-missing` Нет цен на детали — `features/job/JobPage.tsx`
- `phone-job-price` Смета готова — сказать цену — `features/job/JobPage.tsx`
- `phone-job-wait` Ждём ответа клиента — `features/job/JobPage.tsx`
- `phone-job-new-line` В работе — новая позиция — `features/job/JobPage.tsx`
- `phone-job-pay` Инвойс готов — к оплате — `features/job/JobPage.tsx`
- `phone-handover` Проверка перед выдачей — `features/job/HandoverChecks.tsx`, `features/job/JobPage.tsx`
- `phone-job-debt` Уехала — должен — `features/job/JobPage.tsx`
- `phone-job-closed` Закрыт — оплачен — `features/job/JobPage.tsx`

**Приложение подсказывает**

- `phone-job-from-chat` Заказ из WhatsApp — спросить цены — `features/job/JobPage.tsx`, `features/job/Autopilot.tsx`
- `phone-job-turns` Поставщики по очереди — `features/job/JobPage.tsx`, `features/job/AskTurns.tsx`
- `phone-job-answer` Клиент ответил в WhatsApp — `features/job/JobPage.tsx`, `features/job/CustomerAnswer.tsx`
- `phone-job-pay-shot` Клиент прислал чек оплаты — `features/job/JobPage.tsx`, `features/job/PaymentShot.tsx`
- `phone-job-profit` Прибыль открыта — `features/job/JobPage.tsx`
- `phone-job-swipe` Свайп позиции — «В архив» — `features/job/JobPage.tsx`
- `phone-job-locked` Заказ заблокирован — `features/job/JobPage.tsx`

**Позиция · запчасть**

- `phone-line` Карточка позиции — запчасть — `features/job/LineSheet.tsx`, `features/job/PriceBlock.tsx`, `features/job/LineDetail.tsx`, `features/job/LineMedia.tsx`
- `phone-line-vat` Как считать VAT — `features/job/PriceBlock.tsx`
- `phone-line-off` Скидка на позицию — `features/job/LineOff.tsx`, `features/job/PriceBlock.tsx`
- `phone-line-supplier` Выбор поставщика — `features/job/PartTools.tsx`
- `phone-line-offers` Предложения поставщиков — `features/job/Offers.tsx`
- `phone-line-offer-new` Новый вариант цены вручную — `features/job/LineSheet.tsx`
- `phone-line-bought` Предложения — история покупок — `features/job/Offers.tsx`
- `phone-line-catalogs` Каталоги по VIN — `features/job/VinCatalogs.tsx`
- `phone-line-menu` Меню позиции — `features/job/LineSheet.tsx`

**Позиция · работа, услуга, согласованное**

- `phone-line-labour` Карточка позиции — работа — `features/job/LineSheet.tsx`, `features/job/LabourHow.tsx`
- `phone-line-outside` Работа на стороне — `features/job/LineSheet.tsx`
- `phone-line-service` Карточка позиции — услуга — `features/job/LineSheet.tsx`, `features/job/LineExtras.tsx`
- `phone-line-wait` Позиция ждёт ответа клиента — `features/job/JobPage.tsx`
- `phone-line-agreed` Согласованная позиция — `features/job/JobPage.tsx`
- `phone-line-return` Возврат детали поставщику — `features/job/SupplierReturn.tsx`

**Добавить позицию и цену**

- `phone-add-line` Добавить позицию — `features/job/QuickAdd.tsx`
- `phone-add-line-typed` Набрано — подсказки — `features/job/QuickAdd.tsx`
- `phone-add-line-price` Название сразу с ценой — `features/job/QuickAdd.tsx`
- `phone-add-line-batch` Вставлен список — сразу все — `features/job/QuickAdd.tsx`
- `phone-add-line-added` Добавлено — часто вместе — `features/job/QuickAdd.tsx`
- `phone-price` Цена позиции — `features/job/PriceSheet.tsx`, `features/job/PriceBlock.tsx`
- `phone-price-typed` Цена — наценка и прибыль — `features/job/PriceSheet.tsx`, `features/job/PriceBlock.tsx`
- `phone-price-labour` Цена работы — из чего она — `features/job/PriceSheet.tsx`, `features/job/LabourHow.tsx`
- `phone-line-unsaved` Закрыть без сохранения? — `ui/KeepTyped.tsx`
- `phone-job-check-prices` Цены поставило приложение — проверить — `features/job/JobPage.tsx`

**Несколько позиций и проверка**

- `phone-job-pick` Выбор позиций — `features/job/JobPage.tsx`
- `phone-job-parts-batch` Поставщик сразу нескольким — `features/job/PartsBatch.tsx`
- `phone-job-twin` Одна деталь дважды — под позициями — `features/job/JobPage.tsx`, `features/job/LineCheck.tsx`
- `phone-job-line-check` Проверка позиций перед отправкой — `features/job/LineCheck.tsx`, `features/job/QtyCheck.tsx`
- `phone-job-qty-check` Проверьте количество — `features/job/QtyCheck.tsx`, `features/job/JobPage.tsx`
- `phone-job-discount` Скидка на весь заказ — `features/money/DiscountSheet.tsx`
- `phone-job-duplicate` Дублировать заказ — `features/job/Duplicate.tsx`
- `phone-job-bin` Корзина заказа — `features/job/BinSheet.tsx`

**Группы и варианты**

- `phone-job-groups` Две группы работ — `features/job/JobPage.tsx`, `features/job/LineGroups.tsx`
- `phone-group` Лист группы — `features/job/LineGroups.tsx`
- `phone-group-add` Новая группа — какая — `features/job/LineGroups.tsx`
- `phone-group-move` В другую группу — `features/job/LineGroups.tsx`
- `phone-job-draft` Черновик — только для себя — `features/job/JobPage.tsx`, `features/job/LineGroups.tsx`
- `phone-job-advice` Рекомендации клиенту — `features/job/JobPage.tsx`, `features/job/LineGroups.tsx`
- `phone-job-archive` Архив группы открыт — `features/job/JobPage.tsx`
- `phone-job-choice` Группы — варианты на выбор — `features/job/JobPage.tsx`, `features/job/LineGroups.tsx`
- `phone-quote-options` Варианты сметы — `features/job/QuoteOptions.tsx`
- `phone-job-options` Варианты у клиента — какой выбрал — `features/job/JobPage.tsx`

**Машина и визит — листы**

- `phone-job-car-new` «Машина» — ничего ещё не снято — `features/job/CarTab.tsx`, `features/job/PrevVisit.tsx`
- `phone-job-vehicle` Правка машины — `features/customers/`
- `phone-job-vin` Снять VIN — `features/job/CarCover.tsx`
- `phone-job-car-check` Фото или VIN? — `features/ai/CarCheck.tsx`, `services/carPhoto.ts`
- `phone-job-driver` Водитель — `features/job/Driver.tsx`
- `phone-job-customer-docs` Документы клиента — `features/docs/ClientDocs.tsx`
- `phone-job-complaint` Жалоба клиента — `features/job/JobPage.tsx`, `features/job/ComplaintAi.tsx`
- `phone-job-complaint-ru` Жалоба по-русски — «На английский» — `features/job/JobPage.tsx`, `features/job/ComplaintAi.tsx`
- `phone-job-day` День заказа — `features/job/JobDay.tsx`
- `phone-job-due` Срок готовности — `features/job/Due.tsx`
- `phone-job-mechanic` Задание механику — `features/job/MechanicSheet.tsx`

**История и заметки**

- `phone-job-notes-empty` История нового заказа — `features/job/HistoryFeed.tsx`, `features/job/Notes.tsx`
- `phone-job-notes-heard` История · разговор словами — `features/job/HistoryFeed.tsx`, `features/job/Notes.tsx`, `services/heardNotes.ts`
- `phone-notes-write` Заметка набирается — `features/job/Notes.tsx`
- `phone-notes-reply` Ответ на заметку — `features/job/Notes.tsx`
- `phone-notes-pick` Заметка выбрана — что сделать — `features/job/HistoryFeed.tsx`
- `phone-notes-forward` Переслать заметки — `features/job/NotesForward.tsx`
- `phone-notes-record` Запись голоса — `features/job/Notes.tsx`
- `phone-camera-history` Камера «Истории» — `features/quick/SnapCamera.tsx`, `ui/LiveCamera.tsx`
- `phone-circle-title` Кружочек — к какой позиции — `features/job/CircleTitle.tsx`
- `phone-gallery` Все фото и видео заказа — `features/job/GallerySheet.tsx`
- `phone-photo` Просмотр фото — `ui/PhotoViewer.tsx`
- `phone-video` Просмотр видео — `ui/VideoPlayer.tsx`

**Владельцу, клиенту, напомнить**

- `phone-job-owner` Проверка владельцу — `features/job/OwnerCheck.tsx`
- `phone-job-show` Показать клиенту — `features/job/ClientView.tsx`
- `phone-job-remind` Напомнить себе — `features/notify/ReminderSheet.tsx`

**Завершение, отказ, правка, претензия**

- `phone-job-done` «Готово» — выписать инвойс — `features/job/JobPage.tsx`, `features/job/InvoiceConfirm.tsx`
- `phone-job-refuse` Клиент отказался — `features/job/JobPage.tsx`
- `phone-job-amend` Изменить инвойс — `features/job/JobPage.tsx`
- `phone-job-amending` Инвойс открыт для правок — `features/job/JobPage.tsx`
- `phone-claim` Разбор претензии — было и стало — `features/claims/ClaimPage.tsx`
- `phone-claim-warranty` Гарантийный заказ — `features/claims/ClaimPage.tsx`, `services/claims.ts`

## Заказ: отправка, закупка, выдача

**Спросить цены у поставщиков**

- `phone-suppliers-ask` Спросить поставщиков — `features/job/SupplierAsk.tsx`, `services/waAsk.ts`
- `phone-suppliers-ask-all` Все сразу — `features/job/SupplierAsk.tsx`, `services/waAsk.ts`
- `phone-suppliers-ask-text` Текст заявки — `features/job/SupplierAsk.tsx`, `services/waAsk.ts`
- `phone-send-later` Отправить позже — `features/job/SendLater.tsx`
- `phone-suppliers-asked` Кого уже спрашивали — `features/job/SupplierAsk.tsx`, `services/waAsk.ts`

**Смета клиенту**

- `phone-quote-send` Смета клиенту — `ui/SendDialog.tsx`, `ui/DocWay.tsx`, `features/job/sendVersion.ts`
- `phone-quote-send-text` Только текст — все способы — `ui/SendDialog.tsx`, `ui/DocWay.tsx`, `features/job/sendVersion.ts`
- `phone-pdf` PDF сметы — `ui/PdfViewer.tsx`, `pdf/documents.tsx`
- `phone-remind-send` Напомнить о смете — `ui/SendDialog.tsx`, `ui/DocWay.tsx`, `features/job/sendVersion.ts`
- `phone-job-not-gone` Сообщение не ушло — «Повторить» — `features/whatsapp/NotGone.tsx`, `services/waSentMarks.ts`
- `phone-client-link` Страница авто для клиента — `features/job/ClientLink.tsx`, `services/clientPage.ts`
- `phone-link-send` Ссылка на страницу авто — `features/job/ClientLink.tsx`, `ui/SendDialog.tsx`

**Клиент ответил**

- `phone-answer-partly` Согласен на часть — `features/job/CustomerAnswer.tsx`, `services/customerReply.ts`
- `phone-answer-refused` Отказался — `features/job/CustomerAnswer.tsx`, `services/customerReply.ts`
- `phone-answer-which` За какую машину — `features/job/CustomerAnswer.tsx`, `services/customerReply.ts`

**Закупка: клиент → владелец → магазин**

- `phone-buy` Заказать — сначала клиент — `features/job/BuySheet.tsx`, `features/job/BuyOk.tsx`, `services/buyOk.ts`
- `phone-buy-price` Чья цена у детали — `features/job/BuySheet.tsx`
- `phone-buy-owner` Клиент согласен — ход владельца — `features/job/BuySheet.tsx`, `features/job/BuyOk.tsx`, `services/buyOk.ts`
- `phone-wa-confirm` Проверить и отправить — `features/whatsapp/WaConfirm.tsx`, `services/waAuto.ts`
- `phone-buy-asked` Владелец спрошен — `features/job/JobPage.tsx`, `features/job/BuyOk.tsx`
- `phone-buy-ok` Оба согласны — заказать — `features/job/BuySheet.tsx`, `features/job/BuyOk.tsx`, `services/buyOk.ts`
- `phone-buy-confirm` Заказ магазину — проверить — `features/whatsapp/WaConfirm.tsx`, `services/supplierOrder.ts`
- `phone-job-buying` Детали едут — `features/job/JobPage.tsx`, `features/job/BuyOk.tsx`

**Закупка: цена устарела, в долг не дают, без WhatsApp**

- `phone-buy-old-price` Цена магазина устарела — `features/job/BuySheet.tsx`, `features/job/BuyOk.tsx`, `services/buyOk.ts`
- `phone-buy-cash-only` Магазин в долг не даёт — `features/job/BuySheet.tsx`, `features/job/BuyOk.tsx`, `services/buyOk.ts`
- `phone-buy-by-hand` Без WhatsApp — открыть чат — `features/job/BuySheet.tsx`, `features/job/BuyOk.tsx`, `services/buyOk.ts`

**Своё: склад и полка**

- `phone-job-stock` Деталь есть на складе — `features/job/JobPage.tsx`, `services/stock.ts`
- `phone-line-own-stock` Деталь со своего склада — `features/job/LineSheet.tsx`, `features/job/OwnStock.tsx`
- `phone-job-shelf` С полки — масло и фильтр — `features/job/JobPage.tsx`, `features/job/ShelfUse.tsx`
- `phone-shelf-use` Что взять с полки — `features/job/ShelfUse.tsx`
- `phone-job-done-shelf` «Готово» — уйдёт с полки — `features/job/InvoiceConfirm.tsx`, `features/job/ShelfUse.tsx`

**Job card: машина в 3D и её повреждения**

- `phone-jobcard` Job card — повреждения машины — `features/job/JobCard.tsx`, `ui/Car3D.tsx`, `ui/car3d/scene.ts`
- `phone-jobcard-empty` Job card — отметок нет — `features/job/JobCard.tsx`, `ui/Car3D.tsx`, `ui/car3d/scene.ts`
- `phone-jobcard-point` Точка повреждения — `features/job/JobCard.tsx`, `ui/Car3D.tsx`, `ui/car3d/scene.ts`
- `phone-jobcard-parts` Другая деталь — `features/job/JobCard.tsx`, `ui/Car3D.tsx`, `ui/car3d/scene.ts`
- `phone-jobcard-color` Цвет и кузов — `features/job/JobCard.tsx`, `ui/Car3D.tsx`, `ui/car3d/scene.ts`
- `phone-jobcard-pdf` Job card — PDF — `pdf/jobCard.tsx`, `ui/PdfViewer.tsx`

**Съёмка, схема, сканер**

- `phone-circle` Кружочек — запись — `features/job/CircleNote.tsx`
- `phone-diagram` Схема детали — `ui/PhotoViewer.tsx`, `features/job/PartPictures.tsx`
- `phone-diagram-mark` Обвести деталь на схеме — `features/job/MarkEditor.tsx`
- `phone-obd` Отчёт сканера — `features/job/ObdScan.tsx`

**Инвойс**

- `phone-invoice` Инвойс — PDF — `ui/PdfViewer.tsx`, `pdf/invoicePage.tsx`, `services/documents.ts`
- `phone-invoice-send` Инвойс клиенту — `ui/SendDialog.tsx`, `features/job/JobPage.tsx`
- `phone-invoice-told` Клиенту сказано — готово — `features/job/JobPage.tsx`
- `phone-invoice-discount` Скидка в готовом инвойсе — `features/money/DiscountSheet.tsx`
- `phone-invoice-discount-confirm` Изменить инвойс или кредит-нота — `features/money/DiscountSheet.tsx`
- `phone-invoice-credited` Новый инвойс со скидкой — `features/job/JobPage.tsx`, `services/money.ts`
- `phone-credit-note` Кредит-нота — PDF — `pdf/invoicePage.tsx`, `ui/PdfViewer.tsx`

**Оплата**

- `phone-payment` Оплата — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `phone-payment-change` Наличные — сдача — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `phone-payment-transfer` Перевод — номер — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `phone-payment-debt` В долг — подпись клиента — `features/money/PaymentSheets.tsx`, `services/money.ts`, `ui/SignatureBox.tsx`
- `phone-payment-unpaid` Закрыть без денег — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `phone-payment-company` Оплата компании — чек — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `phone-payment-prepay` Предоплата за детали — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `phone-payment-refund` Возврат денег — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `phone-celebration` Оплачено полностью — `ui/components.tsx`, `ui/motion.ts`

**Выдача и гарантия**

- `phone-handed-over` Выдана — «Отменить» — `features/job/JobPage.tsx`, `ui/components.tsx`
- `phone-job-warranty` Аккумулятор — «Гарантия?» — `features/job/JobPage.tsx`, `features/warranty/WarrantySheet.tsx`
- `phone-warranty-empty` Гарантия — снять карточку — `features/warranty/WarrantySheet.tsx`, `services/warranties.ts`
- `phone-warranty` Гарантия — прочитана с фото — `features/warranty/WarrantySheet.tsx`, `services/warranties.ts`

# MyGarage · Телефон: деньги, WhatsApp, разделы

## Деньги

**Учёт**

- `Main` Деньги · Учёт — `features/money/MoneyPage.tsx`, `features/money/LedgerTab.tsx`
- `phone-money-moves` Месяц по способам оплаты — `features/money/LedgerTab.tsx`
- `phone-money-found` Поиск и фильтры — `features/money/LedgerTab.tsx`
- `phone-money-start` Начальный остаток — `features/money/LedgerTab.tsx`
- `phone-money-day-report` Отчёт дня — `features/money/DayReport.tsx`
- `phone-money-excel` Excel книги денег — `features/money/MoneySheetActions.tsx`
- `phone-money-empty` Пустой месяц — `features/money/LedgerTab.tsx`

**Записать расход**

- `phone-money-out` Расход — `features/money/MoneyEntry.tsx`
- `phone-money-link` Для чего: найти машину — `features/money/LinkPicker.tsx`
- `phone-money-link-found` Для чего: по слову — `features/money/LinkPicker.tsx`
- `phone-money-out-car` Расход на заказ — `features/money/MoneyEntry.tsx`, `features/money/LinkPicker.tsx`
- `phone-money-split` Расход частями — `features/money/MoneyEntry.tsx`
- `phone-money-credit` Расход в кредит — `features/money/MoneyEntry.tsx`, `features/money/OwedTo.tsx`
- `phone-money-owed-find` Кому должны · новый человек — `features/money/OwedTo.tsx`
- `phone-money-out-debt` Возврат долга с подписью — `features/money/MoneyEntry.tsx`, `features/money/PaidSign.tsx`
- `phone-money-out-missing` Чего не хватает — `features/money/MoneyEntry.tsx`

**Записать приход**

- `phone-money-in` Приход — `features/money/MoneyEntry.tsx`
- `phone-money-in-category` Новая категория прихода — `features/money/MoneyEntry.tsx`
- `phone-money-in-job` Приход: оплата заказа — `features/money/MoneyEntry.tsx`
- `phone-money-in-debt` Приход: оплата долга — `features/money/MoneyEntry.tsx`

**Операция: открыть и поправить**

- `phone-money-op-expense` Расход с чеком — `features/money/LedgerTab.tsx`, `features/money/PaperLines.tsx`, `features/money/BossSend.tsx`
- `phone-money-op-sum` Поправить сумму — `features/money/LedgerTab.tsx`
- `phone-money-op-payment` Оплата заказа — `features/money/LedgerTab.tsx`
- `phone-money-op-debt` Оплата долга — `features/money/LedgerTab.tsx`
- `phone-money-op-credit` Покупка в кредит — `features/money/LedgerTab.tsx`, `features/money/ExpenseSeller.tsx`, `features/money/OwedTo.tsx`
- `phone-money-op-lender` Долг человеку возвращён — `features/money/LedgerTab.tsx`, `features/money/PaidSign.tsx`

**Касса и закрытие дня**

- `phone-money-cash` Касса — `features/money/MoneyPage.tsx`
- `phone-money-cash-close` Закрыть день · сошлось — `features/money/MoneyPage.tsx`
- `phone-money-cash-short` Закрыть день · не хватает — `features/money/MoneyPage.tsx`
- `phone-money-cash-move` Внести / изъять — `features/money/MoneyPage.tsx`

**Расходы и инвойсы поставщиков**

- `phone-money-expenses` Расходы — `features/money/MoneyPage.tsx`
- `phone-money-papers` Инвойсы поставщиков — `features/money/Papers.tsx`
- `phone-money-papers-find` Найти инвойс по детали — `features/money/Papers.tsx`, `features/money/InvoiceSearch.tsx`
- `phone-money-paper` Инвойс поставщика — `features/money/Papers.tsx`
- `phone-money-paper-photo` Фото инвойса — `ui/PaperImage.tsx`
- `phone-scan-corners` Углы листа на фото чека — `ui/PaperCorners.tsx`, `ui/PaperImage.tsx`
- `phone-money-paper-look` Инвойс: проверить — `features/money/Papers.tsx`
- `phone-money-paper-seller` Чей инвойс — `features/money/Papers.tsx`, `features/parts/Suppliers.tsx`
- `phone-money-papers-empty` Инвойсов ещё нет — `features/money/Papers.tsx`

**Зарплаты**

- `phone-money-salaries` Зарплаты — `features/money/Salaries.tsx`
- `phone-money-salary-pay` Выдать зарплату — `features/money/Salaries.tsx`
- `phone-money-salary-advance` Аванс с подписью — `features/money/Salaries.tsx`
- `phone-money-salary-unsigned` Выдача без подписи — `features/money/Salaries.tsx`
- `phone-money-salary-sign` Подписать выдачу — `features/money/Salaries.tsx`

**Сотрудник**

- `phone-money-staff` Сотрудник — `features/money/StaffPage.tsx`
- `phone-money-deduction` Удержание — `features/money/Salaries.tsx`
- `phone-money-payslip` Расчётный лист — `features/money/StaffPage.tsx`, `pdf/Payslip.tsx`
- `phone-money-staff-edit` Карточка сотрудника — `features/money/Employee.tsx`
- `phone-money-position` Новая должность — `features/money/Employee.tsx`
- `phone-money-staff-new` Новый сотрудник — `features/money/Employee.tsx`

**Нам должны**

- `phone-money-debts` Долги · Нам должны — `features/money/Debts.tsx`
- `phone-money-debtor` Долг компании по месяцам — `features/money/Debts.tsx`
- `phone-money-remind` Напомнить о долге — `features/whatsapp/WaConfirm.tsx`
- `phone-money-debtors-pdf` Список должников PDF — `features/money/Debts.tsx`, `pdf`

**Мы должны**

- `phone-money-owe` Долги · Мы должны — `features/money/Debts.tsx`
- `phone-money-creditor` Что мы должны магазину — `features/money/Debts.tsx`
- `phone-money-pay-supplier` Заплатить магазину — `features/money/Debts.tsx`
- `phone-money-credit-pay` Один кредит — `features/money/Debts.tsx`
- `phone-money-owe-paper` Долг бумагой для владельца — `features/money/OwePaper.tsx`
- `phone-money-lender` Контакт того, кому должны — `features/money/Debts.tsx`

**Платежи и месяцы клиента**

- `phone-money-payments` Платежи долгов — `features/money/DebtPayments.tsx`
- `phone-money-payments-who` Платежи одного клиента — `features/money/DebtPayments.tsx`
- `phone-money-payments-owe` Платежи магазинам — `features/money/DebtPayments.tsx`
- `phone-money-months` Месяцы клиента — `features/money/CustomerMonths.tsx`
- `phone-money-month` Месяц по дням — `features/money/CustomerMonths.tsx`
- `phone-money-month-locked` Закрытый месяц — `features/money/CustomerMonths.tsx`
- `phone-money-month-unlock` Открыть месяц? — `features/money/CustomerMonths.tsx`, `ui/components.tsx`
- `phone-money-old-invoice` Инвойс до приложения — `features/money/CustomerMonths.tsx`

**Выписка клиенту**

- `phone-money-statement` Выписка клиенту — `features/money/Statement.tsx`
- `phone-money-statement-month` Выписка за месяц с Recovery — `features/money/Statement.tsx`
- `phone-money-statement-pdf` Выписка PDF — `features/money/Statement.tsx`, `pdf`

**Money Tracker**

- `phone-money-tracker` Money Tracker · Сводка — `features/money/tracker/TrackerPage.tsx`, `features/money/tracker/ProfitCard.tsx`, `features/money/tracker/charts.tsx`
- `phone-money-tracker-day` Money Tracker · один день — `features/money/tracker/TrackerPage.tsx`
- `phone-money-tracker-owner` Money Tracker · Владелец — `features/money/tracker/TrackerPage.tsx`
- `phone-money-tracker-days` Money Tracker · По дням — `features/money/tracker/TrackerPage.tsx`
- `phone-money-tracker-invoices` Money Tracker · Инвойсы — `features/money/tracker/TrackerPage.tsx`, `features/money/tracker/Invoices.tsx`
- `phone-money-tracker-expenses` Money Tracker · Расходы — `features/money/tracker/TrackerPage.tsx`
- `phone-money-tracker-count` Money Tracker · Сверка — `features/money/tracker/TrackerPage.tsx`

**Money Tracker: листы**

- `phone-money-tracker-loose` Чеки без заказа — `features/money/tracker/Loose.tsx`
- `phone-money-tracker-op` Операция в отчёте — `features/money/tracker/sheets.tsx`
- `phone-money-tracker-type` Вид операции — `features/money/tracker/sheets.tsx`
- `phone-money-tracker-explain` Почему не сошлось — `features/money/tracker/sheets.tsx`
- `phone-money-tracker-receive` Получено от владельца — `features/money/tracker/sheets.tsx`
- `phone-money-tracker-owner-set` Кто владелец — `features/money/tracker/sheets.tsx`
- `phone-money-tracker-export` Отчёт: PDF, Excel, WhatsApp — `features/money/tracker/sheets.tsx`

**Приложение владельца**

- `phone-owner-app` Приложение владельца · ссылки ещё нет — `features/money/OwnerApp.tsx`
- `phone-owner-app-on` Приложение владельца · работает — `features/money/OwnerApp.tsx`

## WhatsApp и Зам

**Чаты**

- `phone-wa` Чаты: клиенты — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-suppliers` Чаты: поставщики — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-work` Чаты: работа — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-personal` Чаты: личные — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-search` Поиск по чатам — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-archive` Архив чатов — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-new` Новый чат — `features/whatsapp/WhatsAppPage.tsx`

**Действия с чатом**

- `phone-wa-row-menu` Удержание чата — `features/whatsapp/WhatsAppPage.tsx`, `features/whatsapp/FocusMenu.tsx`
- `phone-wa-status` Чей это чат — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-pick` Выбрать несколько — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-makes` Марки поставщика — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-swipe-archive` Свайп чата — в архив — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-undo` Убрано в архив — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-swipe-unread` Свайп вправо — непрочитано — `features/whatsapp/WhatsAppPage.tsx`

**Переписка**

- `phone-wa-chat` Переписка с клиентом — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-chat-photos` Смета, фото, голосовое — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`, `features/whatsapp/Album.tsx`
- `phone-wa-chat-kinds` Видео, контакт, документ — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-supplier` Переписка с поставщиком — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-group` Рабочая группа — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-chat-new` Новый номер спрашивает — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-translate` Перевод и текст голосового — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/waExtra.ts`
- `phone-wa-not-sent` Не ушло и в очереди — `features/whatsapp/ChatThread.tsx`, `services/whatsapp.ts`
- `phone-wa-chat-empty` Первое сообщение — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-photo` Фото из чата — `ui/PhotoViewer.tsx`, `features/whatsapp/ChatThread.tsx`
- `phone-wa-draw` Отметить на фото — `ui/PhotoDraw.tsx`
- `phone-draw-crop` Обрезать и повернуть фото — `ui/PhotoDraw.tsx`

**Сообщение**

- `phone-wa-menu` Удержание сообщения — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/FocusMenu.tsx`, `features/whatsapp/ReactBar.tsx`
- `phone-wa-menu-mine` Удержание своего — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/FocusMenu.tsx`, `features/whatsapp/ReactBar.tsx`
- `phone-wa-reply` Ответить на сообщение — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-edit` Исправить своё — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-select` Выбрать сообщения — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-forward` Переслать: кому — `features/whatsapp/ChatPicker.tsx`, `features/whatsapp/ChatThread.tsx`
- `phone-wa-forward-to` Переслать: проверить — `features/whatsapp/ChatPicker.tsx`
- `phone-wa-reactors` Кто отреагировал — `features/whatsapp/Reactors.tsx`
- `phone-wa-pick-text` Выделить текст — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-to-doc` Фото в документы клиента — `features/whatsapp/ChatThread.tsx`, `features/docs/ClientDocs.tsx`
- `phone-wa-delete` Удалить у всех — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`

**Написать**

- `phone-wa-mine` Ответ как я — `features/whatsapp/ChatThread.tsx`, `services/myReply.ts`
- `phone-wa-mine-none` Отвечать не нужно — `features/whatsapp/ChatThread.tsx`, `services/myReply.ts`
- `phone-wa-recording` Запись голосового — `features/whatsapp/ChatThread.tsx`
- `phone-wa-rec-locked` Запись без рук — `features/whatsapp/ChatThread.tsx`
- `phone-wa-voice-review` Прослушать до отправки — `features/whatsapp/ChatThread.tsx`
- `phone-wa-mention` Упомянуть в группе — `features/whatsapp/ChatThread.tsx`
- `phone-wa-slash` Команда «/» — `features/whatsapp/ChatThread.tsx`
- `phone-wa-later` Сообщение на потом — `features/whatsapp/LaterMsgs.tsx`, `services/waLater.ts`

**Приложить**

- `phone-wa-plus` «＋» в чате клиента — `features/whatsapp/ChatQuick.tsx`
- `phone-wa-plus-supplier` «＋» у поставщика — `features/whatsapp/ChatQuick.tsx`
- `phone-wa-files` Фото перед отправкой — `features/whatsapp/Files.tsx`
- `phone-wa-files-kept` Файлы ждут отправки — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/Files.tsx`
- `phone-wa-place` Отправить локацию — `features/whatsapp/GaragePlace.tsx`, `domain/garagePlace.ts`

**Карточка чата**

- `phone-wa-info` Карточка чата клиента — `features/whatsapp/WhatsAppPage.tsx`, `features/whatsapp/ChatSide.tsx`
- `phone-wa-info-docs` Документы чата — `features/whatsapp/WhatsAppPage.tsx`, `features/whatsapp/ChatSide.tsx`
- `phone-wa-info-search` Поиск в чате — `features/whatsapp/WhatsAppPage.tsx`, `features/whatsapp/ChatSide.tsx`
- `phone-wa-info-supplier` Карточка чата поставщика — `features/whatsapp/WhatsAppPage.tsx`, `features/whatsapp/ChatSide.tsx`
- `phone-wa-info-group` Карточка группы — `features/whatsapp/WhatsAppPage.tsx`, `features/whatsapp/ChatSide.tsx`
- `phone-wa-info-new` Новый номер: кто это — `features/whatsapp/WhatsAppPage.tsx`, `features/whatsapp/ChatSide.tsx`
- `phone-wa-add-customer` Добавить клиента из чата — `features/whatsapp/WhatsAppPage.tsx`, `features/customers/forms.tsx`

**Проверить и отправить**

- `phone-wa-pending` Доска: ждут отправки — `features/whatsapp/WaConfirm.tsx`, `services/waConfirm.ts`
- `phone-wa-confirm-many` Проверить и отправить: три — `features/whatsapp/WaConfirm.tsx`, `services/waConfirm.ts`

**Что уходит само**

- `phone-wa-auto` Автоотправка — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`
- `phone-wa-auto-op` Расходы владельцу: сами — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`
- `phone-wa-auto-op-ask` Инвойс владельцу: с проверкой — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`
- `phone-wa-auto-content` Что в сообщении — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`
- `phone-wa-auto-hours` Когда писать клиентам — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`
- `phone-wa-auto-chat` Кому уходит — `features/whatsapp/ChatPicker.tsx`, `features/whatsapp/WaAutoPage.tsx`
- `phone-wa-auto-read` Что ИИ читает в чатах — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`
- `phone-wa-auto-suppliers` Заявки: как спрашивать — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`

**Подключение**

- `phone-wa-setup` WhatsApp мастерской — `features/whatsapp/WaSetupPage.tsx`, `features/whatsapp/WaExport.tsx`
- `phone-wa-setup-code` Привязать кодом — `features/whatsapp/WaSetupPage.tsx`
- `phone-wa-setup-qr` Привязать по QR — `features/whatsapp/WaSetupPage.tsx`
- `phone-wa-export` Чаты из телефона — `features/whatsapp/WaExport.tsx`, `services/waExport.ts`
- `phone-wa-unlink` Отвязать? — `features/whatsapp/WaSetupPage.tsx`
- `phone-wa-off` WhatsApp не привязан — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-starting` Чаты загружаются — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-stale` Нет связи: список сохранён — `features/whatsapp/WhatsAppPage.tsx`
- `phone-wa-no-server` Сервер не подключён — `features/whatsapp/WhatsAppPage.tsx`

**Зам**

- `phone-zam` Зам: главное сейчас — `features/zam/ZamPage.tsx`, `features/zam/StoryCard.tsx`, `domain/zam.ts`
- `phone-zam-reply` Клиент ждёт ответа — `features/zam/ZamPage.tsx`, `features/zam/StoryCard.tsx`, `domain/zam.ts`
- `phone-zam-reminder` Своё напоминание — `features/zam/ZamPage.tsx`, `features/zam/StoryCard.tsx`, `domain/zam.ts`
- `phone-zam-debts` Просроченные долги — `features/zam/ZamPage.tsx`, `features/zam/StoryCard.tsx`, `domain/zam.ts`
- `phone-zam-end` Всё важное рассказано — `features/zam/ZamPage.tsx`, `features/zam/StoryCard.tsx`, `domain/zam.ts`
- `phone-zam-calm` Зам: всё спокойно — `features/zam/ZamPage.tsx`, `features/zam/StoryCard.tsx`, `domain/zam.ts`

**Все дела**

- `phone-todo` Все дела — `features/todo/TodoPage.tsx`, `features/todo/DayRow.tsx`
- `phone-todo-row-open` Строка раскрыта — `features/todo/TodoPage.tsx`, `features/todo/DayRow.tsx`
- `phone-todo-row-menu` Удержание дела — `features/todo/TodoPage.tsx`, `features/todo/DayRow.tsx`
- `phone-todo-snooze` Отложить дело — `features/zam/actions.tsx`
- `phone-todo-sheet` Дело из чата — `features/todo/TodoSheet.tsx`
- `phone-todo-new` Новое дело — `features/todo/TodoSheet.tsx`
- `phone-todo-menu` «⋯» всех дел — `features/todo/TodoPage.tsx`, `features/todo/DayRow.tsx`
- `phone-todo-done` Сделанное сегодня — `features/todo/TodoPage.tsx`, `features/todo/DayRow.tsx`
- `phone-todo-empty` Дел нет — `features/todo/TodoPage.tsx`, `features/todo/DayRow.tsx`

**Уведомления**

- `phone-notify` Уведомления — `features/notify/NotifyPage.tsx`
- `phone-notify-rule` Когда напоминать — `features/notify/NotifyPage.tsx`
- `phone-reminder` Напоминание — `features/notify/ReminderSheet.tsx`
- `phone-reminder-new` Новое напоминание — `features/notify/ReminderSheet.tsx`

## Клиенты, склад, настройки

**Ещё**

- `phone-more` Ещё — `features/more/MorePage.tsx`
- `phone-more-look` Вид: язык, тема, звуки — `ui/Appearance.tsx`
- `phone-more-transfer` Перенести на другое устройство — `features/more/Transfer.tsx`
- `phone-more-cam` Кнопка камеры iPhone — `features/more/CamButtonSheet.tsx`
- `phone-more-setup` Первый запуск: подготовка — `features/board/BoardNotices.tsx`
- `phone-notes` Заметки гаража — `features/more/GarageNotes.tsx`
- `phone-notes-media` Заметки: фото, видео, голос — `features/more/GarageNotes.tsx`, `features/job/Notes.tsx`

**Клиенты**

- `phone-customers` Клиенты — `features/customers/CustomersPage.tsx`
- `phone-customers-find` Поиск клиента — `features/customers/CustomersPage.tsx`
- `phone-customer` Клиент — `features/customers/CustomerPage.tsx`
- `phone-customer-company` Компания — `features/customers/CustomerPage.tsx`
- `phone-customer-edit` Изменить клиента — `features/customers/forms.tsx`
- `phone-customer-new` Новый клиент — `features/customers/forms.tsx`
- `phone-customer-twin` Такой телефон уже есть — `features/customers/forms.tsx`
- `phone-customer-group` Группа компании в WhatsApp — `features/whatsapp/ChatPicker.tsx`

**Машина**

- `phone-vehicle` Машина — `features/customers/VehiclePage.tsx`
- `phone-vehicle-edit` Изменить машину — `features/customers/forms.tsx`
- `phone-vehicle-new` Новая машина клиента — `features/customers/forms.tsx`

**Компания: отчёт и старые инвойсы**

- `phone-customer-report` Отчёт компании — `features/customers/HistoryInvoices.tsx`
- `phone-history-import` Старые инвойсы — `features/customers/HistoryInvoices.tsx`
- `phone-contractor-import` Инвойсы подрядчика — выбрать — `features/customers/ContractorImport.tsx`
- `phone-contractor-plan` Инвойсы подрядчика — что станет — `features/customers/ContractorImport.tsx`

**Сервис по графику**

- `phone-service` Сервис по графику — `features/service/ServicePlanPage.tsx`
- `phone-service-all` Все машины — `features/service/ServicePlanPage.tsx`
- `phone-service-customer` Одна компания — `features/service/ServicePlanPage.tsx`
- `phone-service-send` Сообщение о сервисе — `ui/SendDialog.tsx`, `services/regularService.ts`

**Гарантии и документы**

- `phone-warranties` Гарантии на аккумуляторы — `features/warranty/WarrantiesPage.tsx`
- `phone-warranties-find` Найти карточку по номеру — `features/warranty/WarrantiesPage.tsx`
- `phone-docs` Документы клиентов — `features/docs/DocsPage.tsx`
- `phone-doc` Документ клиента — `features/docs/ClientDocs.tsx`
- `phone-doc-new` Новый документ — `features/docs/ClientDocs.tsx`

**Диагностика**

- `phone-diagnostics` Диагностика — `features/diagnostics/DiagnosticsPage.tsx`
- `phone-diagnostics-settings` Настройки сканера — `features/diagnostics/DiagnosticsPage.tsx`
- `phone-diagnostic` Диагностика машины — `features/diagnostics/DiagnosticPage.tsx`
- `phone-diagnostic-checks` Проверки и причины — `features/diagnostics/DiagSummary.tsx`
- `phone-diagnostic-codes` Ошибки по блокам и сравнение — `features/diagnostics/DiagnosticPage.tsx`
- `phone-diagnostic-stranger` Машины нет в базе — `features/diagnostics/DiagnosticPage.tsx`
- `phone-diagnostic-clean` Ошибок нет — `features/diagnostics/DiagnosticPage.tsx`
- `phone-diagnostic-link` Привязать к заказу — `features/diagnostics/DiagnosticPage.tsx`

**Диагностика: детали в заказ**

- `phone-diagnostic-part` Деталь: почему и как проверить — `features/diagnostics/DiagSummary.tsx`
- `phone-diagnostic-tojob` Деталь в заказ — `features/diagnostics/DiagSummary.tsx`
- `phone-diagnostic-pick` Выбрать детали в заказ — `features/diagnostics/DiagSummary.tsx`

**Склад**

- `phone-parts` Склад — `features/parts/PartsPage.tsx`, `features/parts/Shelf.tsx`, `features/parts/Stock.tsx`
- `phone-shelf` Масло на полке — `features/parts/Shelf.tsx`
- `phone-shelf-new` Новое на полку — `features/parts/Shelf.tsx`
- `phone-stock` Своя деталь — `features/parts/Stock.tsx`
- `phone-stock-new` Новая деталь на склад — `features/parts/Stock.tsx`
- `phone-returns` Возвраты поставщикам — `features/parts/PartsPage.tsx`

**Инвентаризация и приход**

- `phone-count` Инвентаризация: снять полку — `features/parts/Inventory.tsx`
- `phone-count-rows` Полка посчитана по фото — `features/parts/Inventory.tsx`
- `phone-count-row` Поправить строку — `features/parts/Inventory.tsx`
- `phone-count-add` Добавить строку — `features/parts/Inventory.tsx`
- `phone-arrival` Приход товара — `features/parts/Inventory.tsx`

**Поставщики и цены**

- `phone-suppliers` Поставщики — `features/parts/Suppliers.tsx`
- `phone-suppliers-filter` Кто возит Toyota — `features/parts/SupplierFilters.tsx`
- `phone-suppliers-find` Поиск поставщика — `features/parts/Suppliers.tsx`
- `phone-supplier` Карточка поставщика — `features/parts/Suppliers.tsx`
- `phone-supplier-new` Новый поставщик — `features/parts/Suppliers.tsx`
- `phone-supplier-twin` Такой поставщик уже есть — `features/parts/Suppliers.tsx`
- `phone-suppliers-excel` Книга поставщиков — `features/parts/SupplierBookActions.tsx`
- `phone-prices` Цены от поставщиков — `features/parts/PriceBook.tsx`
- `phone-price-part` Цены одной детали — `features/parts/PriceBook.tsx`

**Настройки**

- `phone-settings` Настройки — `features/settings/SettingsPage.tsx`
- `phone-settings-business` Мастерская: реквизиты — `features/settings/SettingsPage.tsx`
- `phone-settings-unsaved` Не сохранено — `features/settings/SettingsPage.tsx`
- `phone-settings-rules` Правила: VAT, предоплата, гарантия — `features/settings/SettingsPage.tsx`
- `phone-settings-texts` Тексты документов — `features/settings/SettingsPage.tsx`
- `phone-settings-staff` Сотрудники — `features/settings/SettingsPage.tsx`

**Настройки · цены и списки**

- `phone-settings-prices` Шаблоны работ — `features/settings/SettingsPage.tsx`
- `phone-settings-template` Шаблон — `features/settings/SettingsPage.tsx`
- `phone-settings-labour` Оплата труда — `features/settings/LabourTab.tsx`
- `phone-settings-follow` Услуга к детали — `features/settings/FollowUps.tsx`
- `phone-settings-labour-work` Цена одной работы — `features/settings/LabourTab.tsx`
- `phone-settings-lists` Списки: жалобы — `features/settings/ListsTab.tsx`
- `phone-settings-services` Справочник услуг — `features/settings/ServicesTab.tsx`
- `phone-settings-service` Услуга — `features/settings/ServicesTab.tsx`
- `phone-settings-service-group` Группа услуг — `features/settings/ServicesTab.tsx`

**Настройки · деньги, данные, сервер**

- `phone-settings-categories` Категории денег — `features/settings/SettingsPage.tsx`
- `phone-settings-category` Категория расхода — `features/settings/SettingsPage.tsx`
- `phone-settings-data` Данные и сервер — `features/settings/ServerCard.tsx`, `features/settings/SettingsPage.tsx`
- `phone-settings-main` Главное устройство — `features/settings/ServerCard.tsx`
- `phone-settings-disconnect` Отключить от сервера — `features/settings/ServerCard.tsx`
- `phone-settings-data-off` Данные: сервер не подключён — `features/settings/ServerCard.tsx`, `features/settings/SettingsPage.tsx`
- `phone-settings-pair` Подключить к серверу — `features/settings/ServerCard.tsx`
- `phone-settings-wipe` Удалить все данные — `features/settings/ServerCard.tsx`, `features/settings/SettingsPage.tsx`
- `phone-settings-diag` Диагностика iPhone — `devtools/diag/DiagSection.tsx`

**Пустые экраны**

- `phone-service-empty` Сервис: никого не ждём — `features/service/ServicePlanPage.tsx`
- `phone-docs-empty` Документов ещё нет — `features/docs/DocsPage.tsx`
- `phone-diagnostics-empty` Диагностик ещё нет — `features/diagnostics/DiagnosticsPage.tsx`
- `phone-shelf-empty` Склад пуст — `features/parts/Shelf.tsx`, `features/parts/Stock.tsx`
- `phone-prices-empty` Цен ещё нет — `features/parts/PriceBook.tsx`
- `phone-crash` Экран с ошибкой — `ui/ErrorBoundary.tsx`, `App.tsx`

# MyGarage · ПК: доска и заказ

## ПК: доска и заказ

**Доска**

- `Main` Доска — карточки — `features/board/DeskBoard.tsx`, `features/board/BoardPage.tsx`
- `pc-board-hover` Карточка под мышью — `features/board/DeskBoard.tsx`, `features/board/BoardPage.tsx`
- `pc-board-list` Доска — список — `features/board/DeskBoard.tsx`, `features/board/BoardPage.tsx`
- `pc-board-list-hover` Строка списка под мышью — `features/board/DeskBoard.tsx`, `features/board/BoardPage.tsx`
- `pc-board-step` Один ход — «Механики» — `features/board/DeskBoard.tsx`, `features/board/BoardPage.tsx`
- `pc-board-debts` Доска — «Долги» — `features/board/DeskBoard.tsx`, `features/board/BoardPage.tsx`
- `pc-board-archive` Доска — «Архив» — `features/board/DeskBoard.tsx`, `features/board/BoardPage.tsx`
- `pc-ai-notice` ИИ завёл заказ из чата — `features/ai/AiNotices.tsx`
- `pc-update-bar` Вышла новая версия — `ui/pwa.tsx`
- `pc-board-empty` Доска — пусто — `features/board/BoardPage.tsx`, `features/board/DeskBoard.tsx`

**Машина на доске**

- `pc-board-menu` Правая кнопка на машине — `features/board/DeskBoard.tsx`, `ui/desk.tsx`
- `pc-board-queue` Очередь машин — `features/board/QueueSheet.tsx`
- `pc-board-view` «Вид» доски — `features/board/BoardViewSheet.tsx`
- `pc-board-delete` Удалить заказ? — `features/orders/DeleteJob.tsx`
- `pc-board-undo` В архив — «Отменить» — `features/board/DeskBoard.tsx`, `ui/components.tsx`

**Меню, поиск, клавиши**

- `pc-side-open` Меню развёрнуто — `App.tsx`, `ui/deskRail.ts`
- `pc-new-menu` «＋» — правая кнопка — `features/quick/QuickActions.tsx`
- `pc-nav-menu` Правая кнопка на разделе — `App.tsx`
- `pc-appearance` «Оформление» — `App.tsx`, `ui/Appearance.tsx`
- `pc-tip` Подсказка под мышью — `ui/deskTips.tsx`
- `pc-keys` Клавиши — «?» — `ui/desk.tsx`
- `pc-palette` Поиск — Ctrl K — `features/search/DeskPalette.tsx`
- `pc-palette-found` Поиск — нашлись машины — `features/search/DeskPalette.tsx`
- `pc-search` Поиск везде — `features/search/SearchPage.tsx`
- `pc-tabs` Несколько вкладок — `App.tsx`, `ui/deskTabs.ts`
- `pc-select-translate` Перевод выделенного текста — `ui/SelectionTranslate.tsx`

**Новый заказ**

- `pc-new-order` Новый заказ — пустой — `features/orders/NewOrderPage.tsx`
- `pc-new-order-filled` Новый заказ — заполнен — `features/orders/NewOrderPage.tsx`
- `pc-new-order-known` Машина уже в базе — `features/orders/NewOrderPage.tsx`
- `pc-new-order-inwork` Машина уже в работе — `features/orders/NewOrderPage.tsx`
- `pc-new-order-name` Клиенты по имени — `features/orders/NewOrderPage.tsx`
- `pc-new-order-later` Запись на время — `features/orders/NewOrderPage.tsx`
- `pc-new-order-draft` Продолжить набранное — `features/orders/NewOrderPage.tsx`

**Экран рядом и большой монитор**

- `pc-twin` Доска и заказ рядом — `App.tsx`, `ui/deskTwin.ts`
- `pc-twin-orders` Два заказа рядом — `App.tsx`, `ui/deskTwin.ts`
- `pc-twin-new` Новый заказ рядом с открытым — `App.tsx`, `ui/deskTwin.ts`
- `pc-board-wide` Доска на 1920 — `features/board/DeskBoard.tsx`
- `pc-job-wide` Заказ на 1920 — `features/job/JobPage.tsx`
- `pc-twin-wide` Доска и заказ на 1920 — `App.tsx`, `ui/deskTwin.ts`

**Заказ — чей ход**

- `pc-job` Заказ в работе — `features/job/JobPage.tsx`
- `pc-job-booked` Запись — ждём машину — `features/job/JobPage.tsx`
- `pc-job-look` Осмотр — позиций нет — `features/job/JobPage.tsx`
- `pc-job-price-missing` Нет цен на детали — `features/job/JobPage.tsx`
- `pc-job-price` Смета готова — сказать цену — `features/job/JobPage.tsx`
- `pc-job-wait` Ждём ответа клиента — `features/job/JobPage.tsx`
- `pc-job-pay` Инвойс готов — к оплате — `features/job/JobPage.tsx`
- `pc-job-out` Оплачено — выдать машину — `features/job/JobPage.tsx`
- `pc-job-debt` Уехала — должен — `features/job/JobPage.tsx`
- `pc-job-closed` Закрыт — оплачен — `features/job/JobPage.tsx`

**Приложение подсказывает**

- `pc-job-answer` Клиент ответил в WhatsApp — `features/job/JobPage.tsx`, `features/job/CustomerAnswer.tsx`
- `pc-job-pay-shot` Клиент прислал чек оплаты — `features/job/JobPage.tsx`, `features/job/PaymentShot.tsx`
- `pc-job-from-chat` Заказ из WhatsApp — спросить цены — `features/job/JobPage.tsx`, `features/job/Autopilot.tsx`
- `pc-job-turns` Поставщики по очереди — `features/job/JobPage.tsx`, `features/job/AskTurns.tsx`
- `pc-job-stock` Деталь есть на складе — `features/job/JobPage.tsx`, `services/stock.ts`
- `pc-job-check-prices` Цены поставило приложение — проверить — `features/job/JobPage.tsx`
- `pc-job-not-gone` Сообщение не ушло — «Повторить» — `features/job/JobPage.tsx`, `features/whatsapp/NotGone.tsx`, `services/waSentMarks.ts`

**Вкладки и действия заказа**

- `pc-job-notes` Вкладка «История» — `features/job/HistoryFeed.tsx`, `features/job/Notes.tsx`
- `pc-notes-write` Заметка набирается — `features/job/Notes.tsx`
- `pc-notes-pick` Заметка выбрана — что сделать — `features/job/HistoryFeed.tsx`
- `pc-notes-forward` Переслать заметки — `features/job/NotesForward.tsx`
- `pc-job-expenses` Вкладка «Расходы» — `features/job/JobMoney.tsx`
- `pc-job-more` «Ещё» — все действия — `features/job/JobActions.tsx`
- `pc-job-status` Чей ход — «Стоит» — `features/board/PlaceSheet.tsx`
- `pc-job-locked` Заказ заблокирован — `features/job/JobPage.tsx`
- `pc-job-show` Показать клиенту — `features/job/ClientView.tsx`

**Добавить и цена**

- `pc-add-line` Добавить позицию — клавиша 1 — `features/job/QuickAdd.tsx`
- `pc-add-line-typed` Набрано — подсказки — `features/job/QuickAdd.tsx`
- `pc-add-line-price` Название сразу с ценой — `features/job/QuickAdd.tsx`
- `pc-add-line-batch` Вставлен список — сразу все — `features/job/QuickAdd.tsx`
- `pc-price` Цены подряд — «Дальше» — `features/job/PriceSheet.tsx`, `features/job/PriceBlock.tsx`
- `pc-price-typed` Цена — наценка и прибыль — `features/job/PriceSheet.tsx`, `features/job/PriceBlock.tsx`
- `pc-price-one` Изменить цену — одна строка — `features/job/PriceSheet.tsx`, `features/job/PriceBlock.tsx`

**Карточка позиции**

- `pc-line` Карточка позиции — запчасть — `features/job/LineSheet.tsx`, `features/job/PriceBlock.tsx`, `features/job/LineDetail.tsx`, `features/job/LineMedia.tsx`
- `pc-line-labour` Карточка позиции — работа — `features/job/LineSheet.tsx`, `features/job/LabourHow.tsx`
- `pc-line-service` Карточка позиции — услуга — `features/job/LineSheet.tsx`, `features/job/LineExtras.tsx`
- `pc-line-agreed` Согласованная позиция — `features/job/LineSheet.tsx`
- `pc-line-more` Меню «⋯» позиции — `features/job/LineSheet.tsx`
- `pc-line-hover` Строка под мышью — `features/job/JobPage.tsx`
- `pc-line-menu` Правая кнопка на строке — `features/job/JobPage.tsx`, `ui/desk.tsx`

**Позиция — поставщик и предложения**

- `pc-line-supplier` Выбор поставщика — `features/job/PartTools.tsx`
- `pc-line-offers` Предложения поставщиков — `features/job/Offers.tsx`
- `pc-line-bought` Предложения — история покупок — `features/job/Offers.tsx`
- `pc-line-catalogs` Каталоги по VIN — `features/job/VinCatalogs.tsx`
- `pc-diagram-mark` Обвести деталь на схеме — `features/job/MarkEditor.tsx`, `features/job/PartPictures.tsx`
- `pc-line-return` Возврат детали поставщику — `features/job/SupplierReturn.tsx`

**Несколько позиций и группы**

- `pc-job-pick` Выбор позиций — `features/job/JobPage.tsx`
- `pc-group-add` Новая группа — какая — `features/job/LineGroups.tsx`
- `pc-job-groups` Две группы работ — `features/job/JobPage.tsx`, `features/job/LineGroups.tsx`
- `pc-group` Лист группы — `features/job/LineGroups.tsx`
- `pc-job-choice` Группы — варианты на выбор — `features/job/JobPage.tsx`, `features/job/LineGroups.tsx`
- `pc-group-move` В другую группу — `features/job/LineGroups.tsx`
- `pc-job-draft` Черновик — только для себя — `features/job/JobPage.tsx`, `features/job/LineGroups.tsx`
- `pc-job-discount` Скидка на весь заказ — `features/money/DiscountSheet.tsx`
- `pc-job-bin` Корзина заказа — `features/job/BinSheet.tsx`
- `pc-job-undo` Строка убрана — «Отменить» — `features/job/JobPage.tsx`, `ui/components.tsx`

**Клиент, машина, механик**

- `pc-job-customer` Клиент заказа — `features/customers/`
- `pc-job-driver` Водитель — `features/job/Driver.tsx`
- `pc-job-docs` Документы клиента — `features/docs/ClientDocs.tsx`
- `pc-plate` Указать номер машины — `features/job/PlateRead.tsx`
- `pc-job-vin` Снять или вписать VIN — `features/job/CarCover.tsx`
- `pc-vin-read` Проверка VIN — `features/job/VinRead.tsx`
- `pc-job-odometer` Пробег — `features/job/Odometer.tsx`
- `pc-job-complaint` Жалоба клиента — `features/job/JobPage.tsx`, `features/job/ComplaintAi.tsx`
- `pc-job-mechanic` Задание механику — `features/job/MechanicSheet.tsx`

**День, напоминания, сообщения**

- `pc-job-due` Срок готовности — `features/job/Due.tsx`
- `pc-job-remind` Напомнить себе — `features/notify/ReminderSheet.tsx`
- `pc-job-day` День заказа — `features/job/JobDay.tsx`
- `pc-job-duplicate` Дублировать заказ — `features/job/Duplicate.tsx`
- `pc-job-report` Отчёт клиенту — `features/job/ShareJob.tsx`
- `pc-job-owner` Проверка владельцу — `features/job/OwnerCheck.tsx`
- `pc-job-refuse` Клиент отказался — `features/job/JobPage.tsx`

**Поставщики и закупка**

- `pc-suppliers-ask` Спросить поставщиков — `features/job/SupplierAsk.tsx`, `services/waAsk.ts`
- `pc-suppliers-asked` Кого уже спрашивали — `features/job/SupplierAsk.tsx`, `services/waAsk.ts`
- `pc-send-later` Отправить позже — `features/job/SendLater.tsx`
- `pc-buy-price` Чья цена у детали — `features/job/BuySheet.tsx`
- `pc-buy` Заказать — сначала клиент — `features/job/BuySheet.tsx`, `features/job/BuyOk.tsx`, `services/buyOk.ts`
- `pc-buy-owner` Клиент согласен — ход владельца — `features/job/BuySheet.tsx`, `features/job/BuyOk.tsx`, `services/buyOk.ts`
- `pc-wa-confirm` Проверить и отправить — `features/whatsapp/WaConfirm.tsx`, `services/waAuto.ts`
- `pc-buy-ok` Оба согласны — заказать — `features/job/BuySheet.tsx`, `features/job/BuyOk.tsx`, `services/buyOk.ts`
- `pc-buy-confirm` Заказ магазину — проверить — `features/whatsapp/WaConfirm.tsx`, `services/supplierOrder.ts`
- `pc-job-buying` Детали едут — `features/job/JobPage.tsx`, `features/job/BuyOk.tsx`

**Смета и инвойс**

- `pc-job-line-check` Проверка позиций перед отправкой — `features/job/LineCheck.tsx`, `features/job/QtyCheck.tsx`
- `pc-quote-send` Смета клиенту — `ui/SendDialog.tsx`, `ui/DocWay.tsx`, `features/job/sendVersion.ts`
- `pc-quote-send-text` Смета — все способы — `ui/SendDialog.tsx`, `ui/DocWay.tsx`, `features/job/sendVersion.ts`
- `pc-quote-options` Варианты сметы — `features/job/QuoteOptions.tsx`
- `pc-pdf` PDF сметы — печать и скачать — `ui/PdfViewer.tsx`, `pdf/documents.tsx`
- `pc-client-link` Страница авто для клиента — `features/job/ClientLink.tsx`, `services/clientPage.ts`
- `pc-job-done` «Готово» — выписать инвойс — `features/job/JobPage.tsx`, `features/job/InvoiceConfirm.tsx`
- `pc-invoice` Инвойс — PDF — `ui/PdfViewer.tsx`, `pdf/invoicePage.tsx`, `services/documents.ts`
- `pc-invoice-discount` Скидка в готовом инвойсе — `features/money/DiscountSheet.tsx`
- `pc-invoice-send` Инвойс клиенту — `ui/SendDialog.tsx`, `features/job/JobPage.tsx`
- `pc-job-amend` Изменить инвойс — `features/job/JobPage.tsx`

**Оплата и выдача**

- `pc-prepay` Предоплата за детали — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `pc-payment` Оплата — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `pc-payment-change` Наличные — сдача — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `pc-payment-debt` В долг — подпись клиента — `features/money/PaymentSheets.tsx`, `services/money.ts`, `ui/SignatureBox.tsx`
- `pc-handed-over` Выдана — «Отменить» — `features/job/JobPage.tsx`, `ui/components.tsx`
- `pc-payment-refund` Возврат денег — `features/money/PaymentSheets.tsx`, `services/money.ts`
- `pc-job-delete` Удалить заказ с документами — `features/orders/DeleteJob.tsx`

**Фото и Job card**

- `pc-gallery` Все фото и видео заказа — `features/job/GallerySheet.tsx`
- `pc-photo` Просмотр фото — `ui/PhotoViewer.tsx`
- `pc-claim` Разбор претензии — было и стало — `features/claims/ClaimPage.tsx`
- `pc-jobcard` Job card — повреждения — `features/job/JobCard.tsx`, `ui/Car3D.tsx`, `ui/car3d/scene.ts`
- `pc-jobcard-point` Точка повреждения — `features/job/JobCard.tsx`, `ui/Car3D.tsx`, `ui/car3d/scene.ts`
- `pc-jobcard-pdf` Job card — PDF — `pdf/jobCard.tsx`, `ui/PdfViewer.tsx`

# MyGarage · ПК: деньги, WhatsApp, разделы

## ПК: деньги, WhatsApp, база

**Деньги · Учёт**

- `Main` Деньги · Учёт — `features/money/MoneyPage.tsx`, `features/money/MoneyOverview.tsx`, `features/money/LedgerTab.tsx`
- `pc-money-moves` Приход и расход по способам — `features/money/LedgerTab.tsx`
- `pc-money-found` Поиск и фильтры — `features/money/LedgerTab.tsx`
- `pc-money-start` Начальный остаток — `features/money/LedgerTab.tsx`
- `pc-money-day-report` Отчёт дня владельцу — `features/money/DayReport.tsx`
- `pc-money-excel` Excel книги денег — `features/money/MoneySheetActions.tsx`

**Записать расход и приход**

- `pc-money-out` Расход — `features/money/MoneyEntry.tsx`
- `pc-money-link` Для чего: найти машину — `features/money/LinkPicker.tsx`
- `pc-money-out-car` Расход на заказ — `features/money/MoneyEntry.tsx`, `features/money/LinkPicker.tsx`
- `pc-money-split` Расход частями — `features/money/MoneyEntry.tsx`
- `pc-money-credit` Расход в кредит — `features/money/MoneyEntry.tsx`, `features/money/OwedTo.tsx`
- `pc-money-out-debt` Возврат долга с подписью — `features/money/MoneyEntry.tsx`, `features/money/PaidSign.tsx`
- `pc-money-in` Приход — `features/money/MoneyEntry.tsx`
- `pc-money-in-debt` Приход: оплата долга — `features/money/MoneyEntry.tsx`

**Операция раскрыта**

- `pc-money-op-expense` Расход с чеком — `features/money/LedgerTab.tsx`, `features/money/PaperLines.tsx`, `features/money/BossSend.tsx`
- `pc-money-op-payment` Оплата заказа — `features/money/LedgerTab.tsx`
- `pc-money-op-debt` Оплата долга — `features/money/LedgerTab.tsx`

**Касса и расходы**

- `pc-money-cash` Касса — `features/money/MoneyPage.tsx`
- `pc-money-cash-close` Закрыть день · не хватает — `features/money/MoneyPage.tsx`
- `pc-money-cash-move` Внести / изъять — `features/money/MoneyPage.tsx`
- `pc-money-expenses` Расходы — `features/money/MoneyPage.tsx`

**Инвойсы поставщиков**

- `pc-money-papers` Инвойсы поставщиков — `features/money/Papers.tsx`
- `pc-money-papers-find` Найти инвойс по детали — `features/money/Papers.tsx`, `features/money/InvoiceSearch.tsx`
- `pc-money-paper` Инвойс поставщика — `features/money/Papers.tsx`
- `pc-money-paper-photo` Фото инвойса — `ui/PaperImage.tsx`
- `pc-money-paper-look` Инвойс: проверить — `features/money/Papers.tsx`

**Долги**

- `pc-money-debts` Долги: нам и мы — `features/money/Debts.tsx`
- `pc-money-debtor` Долги раскрыты — `features/money/Debts.tsx`
- `pc-money-pay-supplier` Заплатить магазину — `features/money/Debts.tsx`
- `pc-money-credit-pay` Один кредит — `features/money/Debts.tsx`
- `pc-money-owe-paper` Долг бумагой для владельца — `features/money/OwePaper.tsx`
- `pc-money-remind` Напомнить о долге — `ui/SendDialog.tsx`

**Платежи, месяцы, выписка**

- `pc-money-payments` Платежи долгов — `features/money/DebtPayments.tsx`
- `pc-money-months` Компания по месяцам — `features/money/CustomerMonths.tsx`
- `pc-money-month-locked` Закрытый месяц — `features/money/CustomerMonths.tsx`
- `pc-money-statement` Выписка из долгов — `features/money/Statement.tsx`
- `pc-money-statement-pdf` Выписка PDF — `features/money/Statement.tsx`, `ui/PdfViewer.tsx`

**Зарплаты**

- `pc-money-salaries` Зарплаты — `features/money/Salaries.tsx`
- `pc-money-salary-pay` Выдать зарплату — `features/money/Salaries.tsx`
- `pc-money-salary-advance` Аванс с подписью — `features/money/Salaries.tsx`
- `pc-money-staff-new` Новый сотрудник — `features/money/Employee.tsx`
- `pc-money-staff` Сотрудник — `features/money/StaffPage.tsx`
- `pc-money-deduction` Удержание — `features/money/Salaries.tsx`
- `pc-money-staff-edit` Карточка сотрудника — `features/money/Employee.tsx`
- `pc-money-payslip` Расчётный лист — `features/money/StaffPage.tsx`, `ui/PdfViewer.tsx`, `pdf/Payslip.tsx`

**Money Tracker**

- `pc-money-tracker` Money Tracker · Сводка — `features/money/tracker/TrackerPage.tsx`, `features/money/tracker/ProfitCard.tsx`, `features/money/tracker/charts.tsx`
- `pc-money-tracker-owner` Money Tracker · Владелец — `features/money/tracker/TrackerPage.tsx`
- `pc-money-tracker-days` Money Tracker · По дням — `features/money/tracker/TrackerPage.tsx`
- `pc-money-tracker-invoices` Money Tracker · Инвойсы — `features/money/tracker/TrackerPage.tsx`, `features/money/tracker/Invoices.tsx`
- `pc-money-tracker-expenses` Money Tracker · Расходы — `features/money/tracker/TrackerPage.tsx`
- `pc-money-tracker-count` Money Tracker · Сверка — `features/money/tracker/TrackerPage.tsx`

**Money Tracker: окна**

- `pc-money-tracker-day` Money Tracker · один день — `features/money/tracker/TrackerPage.tsx`
- `pc-money-tracker-op` Операция в отчёте — `features/money/tracker/sheets.tsx`
- `pc-money-tracker-loose` Чеки без заказа — `features/money/tracker/Loose.tsx`
- `pc-money-tracker-explain` Почему не сошлось — `features/money/tracker/sheets.tsx`
- `pc-money-tracker-export` Отчёт: PDF, Excel, WhatsApp — `features/money/tracker/sheets.tsx`
- `pc-money-tracker-receive` Получено от владельца — `features/money/tracker/sheets.tsx`
- `pc-owner-app` Приложение владельца — `features/money/OwnerApp.tsx`

**WhatsApp: чаты**

- `pc-wa` WhatsApp: чаты — `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-suppliers` Чаты: поставщики — `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-work` Чаты: работа — `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-personal` Чаты: личные — `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-search` Поиск по чатам — `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-archive` Архив чатов — `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-list-menu` «⋮» списка чатов — `features/whatsapp/WhatsAppPage.tsx`, `features/whatsapp/waAlerts.ts`
- `pc-wa-row-menu` Правая кнопка на чате — `features/whatsapp/WhatsAppPage.tsx`, `ui/desk.tsx`
- `pc-wa-status` Чей это чат — `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-pick` Выбрать несколько — `features/whatsapp/WhatsAppPage.tsx`

**Переписка**

- `pc-wa-chat` Переписка с клиентом — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-chat-photos` Смета, фото, голосовое — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`, `features/whatsapp/Album.tsx`
- `pc-wa-supplier` Переписка с поставщиком — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-group` Рабочая группа — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-translate` Перевод и текст голосового — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/waExtra.ts`
- `pc-wa-in-chat` Поиск в чате — `features/whatsapp/ChatSide.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-new` Новый чат — `features/whatsapp/WhatsAppPage.tsx`

**Данные контакта**

- `pc-wa-info` Данные контакта: клиент — `features/whatsapp/ChatSide.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-info-supplier` Данные контакта: поставщик — `features/whatsapp/ChatSide.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-info-group` Данные группы — `features/whatsapp/ChatSide.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-info-new` Новый номер: кто это — `features/whatsapp/ChatSide.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-add-customer` Добавить клиента из чата — `features/whatsapp/WhatsAppPage.tsx`, `features/customers/forms.tsx`

**Сообщение**

- `pc-wa-menu` Правая кнопка на сообщении — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/ReactBar.tsx`, `ui/desk.tsx`
- `pc-wa-react` Реакция наведением — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/ReactBar.tsx`, `ui/desk.tsx`
- `pc-wa-menu-mine` Правая кнопка на своём — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/ReactBar.tsx`, `ui/desk.tsx`
- `pc-wa-edit` Исправить своё — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-reply` Ответить на сообщение — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-reactors` Кто отреагировал — `features/whatsapp/Reactors.tsx`
- `pc-wa-not-sent` Не ушло и в очереди — `features/whatsapp/ChatThread.tsx`, `services/whatsapp.ts`
- `pc-wa-photo` Фото из чата — `ui/PhotoViewer.tsx`, `features/whatsapp/ChatThread.tsx`
- `pc-wa-draw` Отметить на фото — `ui/PhotoDraw.tsx`

**Выбрать, переслать, удалить**

- `pc-wa-select` Выбрать сообщения — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-forward` Переслать: кому — `features/whatsapp/ChatPicker.tsx`
- `pc-wa-delete` Удалить у всех — `features/whatsapp/ChatThread.tsx`, `features/whatsapp/MessageParts.tsx`, `features/whatsapp/WhatsAppPage.tsx`

**Написать и приложить**

- `pc-wa-quick-replies` Быстрые ответы над полем — `features/whatsapp/QuickReplies.tsx`, `services/quickReplies.ts`
- `pc-wa-plus` «＋»: что приложить — `features/whatsapp/ChatThread.tsx`
- `pc-wa-quick` Что по заказу клиента — `features/whatsapp/ChatQuick.tsx`
- `pc-wa-head-menu` «⋮» переписки — `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-emoji` Смайлы — `features/whatsapp/ChatThread.tsx`
- `pc-wa-files` Фото перед отправкой — `features/whatsapp/Files.tsx`
- `pc-wa-place` Отправить локацию — `features/whatsapp/GaragePlace.tsx`, `domain/garagePlace.ts`
- `pc-wa-recording` Запись голосового — `features/whatsapp/ChatThread.tsx`
- `pc-wa-voice-review` Прослушать до отправки — `features/whatsapp/ChatThread.tsx`
- `pc-wa-mine` Ответ как я — `features/whatsapp/ChatThread.tsx`, `services/myReply.ts`
- `pc-wa-mention` Упомянуть в группе — `features/whatsapp/ChatThread.tsx`

**Проверить и отправить**

- `pc-wa-pending` Ждут отправки — `features/whatsapp/WaConfirm.tsx`, `services/waConfirm.ts`
- `pc-wa-send` Проверить сообщение — `features/whatsapp/WaConfirm.tsx`, `services/waConfirm.ts`

**Подключение и автоотправка**

- `pc-wa-setup` WhatsApp мастерской — `features/whatsapp/WaSetupPage.tsx`, `features/whatsapp/WaExport.tsx`
- `pc-wa-setup-qr` Привязать по QR — `features/whatsapp/WaSetupPage.tsx`
- `pc-wa-off` WhatsApp не привязан — `features/whatsapp/WhatsAppPage.tsx`
- `pc-wa-auto` Автоотправка — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`
- `pc-wa-auto-op` Расходы владельцу: сами — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`
- `pc-wa-auto-content` Что в сообщении — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`
- `pc-wa-auto-read` Что ИИ читает в чатах — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`
- `pc-wa-auto-suppliers` Заявки: как спрашивать — `features/whatsapp/WaAutoPage.tsx`, `services/waAuto.ts`, `domain/waSelf.ts`

**Зам и все дела**

- `pc-zam` Зам: главное сейчас — `features/zam/ZamPage.tsx`, `features/zam/StoryCard.tsx`, `domain/zam.ts`
- `pc-zam-calm` Зам: всё спокойно — `features/zam/ZamPage.tsx`, `features/zam/StoryCard.tsx`, `domain/zam.ts`
- `pc-todo` Все дела — `features/todo/TodoPage.tsx`, `features/todo/DayRow.tsx`
- `pc-todo-row-open` Дело раскрыто — `features/todo/TodoPage.tsx`, `features/todo/DayRow.tsx`
- `pc-todo-menu` Правая кнопка на деле — `features/todo/TodoPage.tsx`, `features/todo/DayRow.tsx`, `ui/desk.tsx`
- `pc-todo-snooze` Отложить дело — `features/zam/actions.tsx`
- `pc-todo-more` «⋯» всех дел — `features/todo/TodoPage.tsx`, `features/todo/DayRow.tsx`
- `pc-todo-new` Новое дело — `features/todo/TodoSheet.tsx`
- `pc-todo-sheet` Дело из чата — `features/todo/TodoSheet.tsx`

**Уведомления**

- `pc-notify` Уведомления — `features/notify/NotifyPage.tsx`
- `pc-notify-rule` Когда напоминать — `features/notify/NotifyPage.tsx`
- `pc-reminder` Напоминание — `features/notify/ReminderSheet.tsx`

**Клиенты**

- `pc-customers` Клиенты — `features/customers/CustomersPage.tsx`
- `pc-customers-find` Поиск клиента — `features/customers/CustomersPage.tsx`
- `pc-customers-none` Клиент не нашёлся — `features/customers/CustomersPage.tsx`, `ui/DataTable.tsx`
- `pc-customer-new` Новый клиент — `features/customers/forms.tsx`
- `pc-customer` Клиент — `features/customers/CustomerPage.tsx`
- `pc-customer-company` Компания — `features/customers/CustomerPage.tsx`
- `pc-customer-edit` Изменить клиента — `features/customers/forms.tsx`
- `pc-customer-group` Группа компании в WhatsApp — `features/whatsapp/ChatPicker.tsx`

**Машина и бумаги компании**

- `pc-vehicle` Машина — `features/customers/VehiclePage.tsx`
- `pc-vehicle-edit` Изменить машину — `features/customers/forms.tsx`
- `pc-vehicle-new` Новая машина клиента — `features/customers/forms.tsx`
- `pc-customer-report` Отчёт компании — `features/customers/HistoryInvoices.tsx`
- `pc-history-import` Старые инвойсы — `features/customers/HistoryInvoices.tsx`
- `pc-contractor` Инвойсы подрядчика — `features/customers/ContractorImport.tsx`

**Сервис, гарантии, документы**

- `pc-service` Сервис по графику — `features/service/ServicePlanPage.tsx`
- `pc-service-all` Сервис: все машины — `features/service/ServicePlanPage.tsx`
- `pc-service-send` Сообщение о сервисе — `ui/SendDialog.tsx`, `services/regularService.ts`
- `pc-warranties` Гарантии на аккумуляторы — `features/warranty/WarrantiesPage.tsx`
- `pc-warranty` Гарантия аккумулятора — `features/warranty/WarrantySheet.tsx`
- `pc-docs` Документы клиентов — `features/docs/DocsPage.tsx`
- `pc-doc` Документ клиента — `features/docs/ClientDocs.tsx`
- `pc-doc-new` Новый документ — `features/docs/ClientDocs.tsx`

**Диагностика**

- `pc-diagnostics` Диагностика — `features/diagnostics/DiagnosticsPage.tsx`
- `pc-diagnostics-settings` Настройки сканера — `features/diagnostics/DiagnosticsPage.tsx`
- `pc-diagnostic` Диагностика машины — `features/diagnostics/DiagnosticPage.tsx`
- `pc-diagnostic-codes` Причины, сравнение, ошибки — `features/diagnostics/DiagnosticPage.tsx`, `features/diagnostics/DiagSummary.tsx`
- `pc-diagnostic-tojob` Деталь в заказ — `features/diagnostics/DiagSummary.tsx`
- `pc-diagnostic-stranger` Машины нет в базе — `features/diagnostics/DiagnosticPage.tsx`
- `pc-diagnostic-link` Привязать к заказу — `features/diagnostics/DiagnosticPage.tsx`

**Склад**

- `pc-parts` Склад: масла и детали — `features/parts/PartsPage.tsx`, `features/parts/Shelf.tsx`, `features/parts/Stock.tsx`
- `pc-shelf` Масло на полке — `features/parts/Shelf.tsx`
- `pc-shelf-new` Новое на полку — `features/parts/Shelf.tsx`
- `pc-stock` Своя деталь — `features/parts/Stock.tsx`
- `pc-stock-new` Новая деталь на склад — `features/parts/Stock.tsx`
- `pc-returns` Возвраты поставщикам — `features/parts/PartsPage.tsx`
- `pc-count` Инвентаризация: полка посчитана — `features/parts/Inventory.tsx`
- `pc-count-row` Поправить строку — `features/parts/Inventory.tsx`
- `pc-arrival` Приход товара — `features/parts/Inventory.tsx`

**Поставщики и цены**

- `pc-suppliers` Поставщики — `features/parts/Suppliers.tsx`
- `pc-suppliers-filter` Кто возит Toyota — `features/parts/SupplierFilters.tsx`
- `pc-suppliers-find` Поиск поставщика — `features/parts/Suppliers.tsx`
- `pc-supplier` Карточка поставщика — `features/parts/Suppliers.tsx`
- `pc-supplier-new` Новый поставщик — `features/parts/Suppliers.tsx`
- `pc-suppliers-excel` Книга поставщиков — `features/parts/SupplierBookActions.tsx`
- `pc-prices` Цены от поставщиков — `features/parts/PriceBook.tsx`
- `pc-price-part` Цены одной детали — `features/parts/PriceBook.tsx`

**Настройки**

- `pc-settings` Настройки: мастерская — `features/settings/SettingsPage.tsx`
- `pc-settings-unsaved` Не сохранено — `features/settings/SettingsPage.tsx`
- `pc-settings-rules` Правила: VAT, предоплата — `features/settings/SettingsPage.tsx`
- `pc-settings-texts` Тексты документов — `features/settings/SettingsPage.tsx`
- `pc-settings-staff` Сотрудники — `features/settings/SettingsPage.tsx`
- `pc-settings-prices` Шаблоны работ — `features/settings/SettingsPage.tsx`
- `pc-settings-labour` Оплата труда — `features/settings/LabourTab.tsx`
- `pc-settings-lists` Списки: жалобы — `features/settings/ListsTab.tsx`
- `pc-settings-services` Справочник услуг — `features/settings/ServicesTab.tsx`
- `pc-settings-categories` Категории денег — `features/settings/SettingsPage.tsx`

**Настройки: окна**

- `pc-settings-template` Шаблон работы — `features/settings/SettingsPage.tsx`
- `pc-settings-follow` Услуга к детали — `features/settings/FollowUps.tsx`
- `pc-settings-labour-work` Цена одной работы — `features/settings/LabourTab.tsx`
- `pc-settings-service` Услуга — `features/settings/ServicesTab.tsx`
- `pc-settings-service-pick` Описание: какая услуга — `features/settings/ServicesTab.tsx`
- `pc-settings-category` Категория расхода — `features/settings/SettingsPage.tsx`

**Данные и сервер**

- `pc-settings-data` Данные и сервер — `features/settings/ServerCard.tsx`, `features/settings/SettingsPage.tsx`
- `pc-settings-data-off` Данные: сервер не подключён — `features/settings/ServerCard.tsx`, `features/settings/SettingsPage.tsx`
- `pc-settings-pair` Подключить к серверу — `features/settings/ServerCard.tsx`
- `pc-settings-disconnect` Отключить от сервера — `features/settings/ServerCard.tsx`
- `pc-settings-reset` Удалить все данные — `features/settings/ServerCard.tsx`, `features/settings/SettingsPage.tsx`

**Ещё и заметки**

- `pc-more` Ещё — `features/more/MorePage.tsx`
- `pc-transfer` На другое устройство — `features/more/Transfer.tsx`
- `pc-notes` Заметки гаража — `features/more/GarageNotes.tsx`

# MyGarage · Владелец, клиент, документы

## Приложение владельца

**Главная**

- `Main` Главная — `owner/app/home.tsx`
- `owner-home-new` Новая операция — `owner/app/home.tsx`
- `owner-home-away` Мастерская не на связи — `owner/app/home.tsx`
- `owner-home-ru` Главная по-русски — `owner/app/home.tsx`
- `owner-cash` Наличные — `owner/app/cash.tsx`
- `owner-settings` Настройки — `owner/app/settings.tsx`
- `owner-settings-ask` Настройки: уведомления не включены — `owner/app/settings.tsx`

**Долги**

- `owner-debts` Долги — `owner/app/debts.tsx`
- `owner-debtor` Должник: компания — `owner/app/debts.tsx`
- `owner-client-all` Все деньги клиента — `owner/app/operation.tsx`
- `owner-creditor` Должны магазину — `owner/app/debts.tsx`
- `owner-credit` Покупка в долг — `owner/app/operation.tsx`

**История**

- `owner-history` История — `owner/app/history.tsx`
- `owner-day` День — `owner/app/cash.tsx`
- `owner-history-when` Когда — `owner/app/history.tsx`, `owner/app/parts.tsx`
- `owner-history-what` На что — `owner/app/history.tsx`, `owner/app/parts.tsx`
- `owner-history-way` Чем платили — `owner/app/history.tsx`, `owner/app/parts.tsx`
- `owner-history-who` Кто — `owner/app/history.tsx`, `owner/app/parts.tsx`
- `owner-history-cash` История: только наличные — `owner/app/history.tsx`
- `owner-search` Поиск — `owner/app/history.tsx`
- `owner-search-none` Ничего не нашлось — `owner/app/history.tsx`

**Операция: расходы**

- `owner-expense` Расход с чеком — `owner/app/operation.tsx`
- `owner-photo` Чек во весь экран — `owner/app/viewer.tsx`
- `owner-salary` Зарплата с подписью — `owner/app/operation.tsx`
- `owner-split` Одна покупка — двумя способами — `owner/app/operation.tsx`
- `owner-op-gone` Операции больше нет — `owner/app/operation.tsx`

**Операция: приходы и касса**

- `owner-income` Оплата клиента — `owner/app/operation.tsx`
- `owner-company-paid` Оплата компании за месяц — `owner/app/operation.tsx`
- `owner-from-you` Деньги от владельца — `owner/app/operation.tsx`
- `owner-collection` Деньги владельцу — `owner/app/operation.tsx`
- `owner-count` Касса не сошлась — `owner/app/operation.tsx`
- `owner-count-ok` Касса сошлась — `owner/app/operation.tsx`

**Инвойсы**

- `owner-invoices` Инвойсы — `owner/app/invoices.tsx`
- `owner-invoices-unpaid` Неоплаченные — `owner/app/invoices.tsx`
- `owner-invoices-months` Выбор месяца — `owner/app/parts.tsx`
- `owner-invoices-search` Поиск инвойса — `owner/app/invoices.tsx`

**Инвойс и клиент**

- `owner-invoice` Инвойс — `owner/app/invoices.tsx`
- `owner-invoice-pdf` PDF инвойса — `owner/app/viewer.tsx`, `owner/app/paper.tsx`
- `owner-invoice-part` Инвойс: оплачен частью — `owner/app/invoices.tsx`
- `owner-invoice-late` Инвойс: просрочен — `owner/app/invoices.tsx`
- `owner-invoice-to-you` Инвойс: оплачен владельцу — `owner/app/invoices.tsx`
- `owner-client` Клиент — `owner/app/debts.tsx`
- `owner-client-clear` Клиент ничего не должен — `owner/app/debts.tsx`

**Месяц**

- `owner-month` Месяц: расход — `owner/app/month.tsx`, `owner/app/charts.tsx`
- `owner-month-in` Месяц: приход — `owner/app/month.tsx`, `owner/app/charts.tsx`
- `owner-month-choose` Другой месяц — `owner/app/parts.tsx`
- `owner-months` Всё время — `owner/app/month.tsx`
- `owner-sum` Запчасти: по дням — `owner/app/operation.tsx`
- `owner-sum-names` Запчасти: по магазинам — `owner/app/operation.tsx`
- `owner-receipts` Все чеки месяца — `owner/app/month.tsx`

**Открыть впервые**

- `owner-begin` Поставить на экран: iPhone — `owner/app/begin.tsx`
- `owner-begin-android` Поставить на экран: Android — `owner/app/begin.tsx`
- `owner-begin-elsewhere` Открыто не в Safari — `owner/app/begin.tsx`
- `owner-ask` Включить уведомления? — `owner/app/begin.tsx`
- `owner-paste` Вставлена не та ссылка — `owner/app/begin.tsx`
- `owner-link-unknown` Ссылка не подходит — `owner/app/begin.tsx`
- `owner-link-off` Ссылка владельца выключена — `owner/app/begin.tsx`
- `owner-lost` Первый вход: нет связи — `owner/app/main.tsx`

## Страница клиента

**Машина в мастерской**

- `client-work` В работе — `client/main.ts`
- `client-videos` Видео и фото ремонта — `client/circles.ts`, `client/main.ts`
- `client-quotes` Сметы и рекомендации — `client/main.ts`
- `client-end` Следующий сервис, вопрос, подвал — `client/trust.ts`, `client/chat.ts`, `client/main.ts`
- `client-booked` Записан — `client/main.ts`
- `client-wait` Ждём решения клиента — `client/main.ts`
- `client-ready` Готова — `client/main.ts`
- `client-work-ru` В работе, по-русски — `client/main.ts`

**Открыто со страницы**

- `client-photo` Фото во весь экран — `client/viewer.ts`
- `client-circle` Кружочек — `client/circles.ts`
- `client-ask` Помощник мастерской — `client/chat.ts`
- `client-ask-answer` Ответ помощника — `client/chat.ts`

**После выдачи**

- `client-done` Выдана: всё готово — `client/main.ts`
- `client-rate` Оценка работы — `client/trust.ts`
- `client-rated` Спасибо за оценку — `client/trust.ts`

**Ссылка не открылась**

- `client-saved` Нет связи: страница как была — `client/main.ts`
- `client-off` Ссылка выключена — `client/main.ts`
- `client-broken` Ссылка неполная — `client/main.ts`
- `client-away` Мастерская не отвечает — `client/main.ts`

**На компьютере**

- `client-wide` На компьютере — `client/main.ts`
- `client-wide-ask` Помощник на компьютере — `client/chat.ts`

## Документы

**Смета**

- `doc-quotation` Смета (и рекомендации) — `pdf/documents.tsx`, `pdf/advice.tsx`
- `doc-quotation-parts` Смета: части ремонта — `pdf/documents.tsx`
- `doc-quotation-groups` Смета: группы на выбор — `pdf/documents.tsx`
- `doc-quotation-options` Смета: варианты — `pdf/documents.tsx`

**Инвойс**

- `doc-invoice` Инвойс компании, с VAT — `pdf/invoicePage.tsx`, `pdf/garage.tsx`
- `doc-invoice-paid` Инвойс оплачен — `pdf/invoicePage.tsx`, `pdf/garage.tsx`
- `doc-invoice-part` Инвойс: скидка и аванс — `pdf/invoicePage.tsx`, `pdf/garage.tsx`
- `doc-invoice-no-vat` Инвойс без VAT — `pdf/invoicePage.tsx`, `pdf/garage.tsx`
- `doc-credit-note` Кредит-нота — `pdf/invoicePage.tsx`, `pdf/documents.tsx`

**Оплата и долг**

- `doc-receipt` Квитанция оплаты заказа — `pdf/documents.tsx`
- `doc-debt-receipt` Квитанция оплаты долга — `pdf/documents.tsx`
- `doc-debt` Расписка о долге — `pdf/documents.tsx`

**Выписки и отчёты по клиентам**

- `doc-statement` Выписка компании — `pdf/statement.tsx`
- `doc-customer-report` Отчёт клиенту за период — `pdf/customerReport.tsx`
- `doc-debtors` Нам должны — `pdf/debtors.tsx`

**Машина: приёмка, выдача, диагностика**

- `doc-job-card` Job card: повреждения — `pdf/jobCard.tsx`
- `doc-check-in` Акт приёмки — `pdf/documents.tsx`
- `doc-hand-over` Акт выдачи — `pdf/documents.tsx`
- `doc-diagnostic` Диагностика сканером — `pdf/scanDiag.tsx`
- `doc-diagnostic-ai` Диагностика с выводом ИИ — `pdf/scanDiag.tsx`

**Владельцу и сотрудникам**

- `doc-owner-check` Проверка владельцу — `pdf/ownerCheck.tsx`
- `doc-day` Отчёт дня — `pdf/dayReport.tsx`
- `doc-finance` Отчёт за период — `pdf/finance.tsx`
- `doc-owe` Долг поставщику — владельцу — `pdf/owePaper.tsx`
- `doc-papers` Чек магазина с нашим инвойсом — `pdf/documents.tsx`
- `doc-payslip` Расчётный лист — `pdf/payslip.tsx`
