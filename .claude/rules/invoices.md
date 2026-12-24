---
paths:
  - "app/src/db/db.ts"
  - "app/src/devtools/feedback/render.ts"
  - "app/src/domain/discount.ts"
  - "app/src/domain/invoice.ts"
  - "app/src/domain/items.ts"
  - "app/src/domain/money.ts"
  - "app/src/domain/profit.ts"
  - "app/src/domain/reports.ts"
  - "app/src/domain/vat.ts"
  - "app/src/features/job/LineOff.tsx"
  - "app/src/services/discount.ts"
  - "app/src/services/messages.ts"
  - "app/src/services/serial.ts"
  - "app/src/services/sync/numbers.ts"
  - "server/src/numbers.mjs"
---

Деньги в документах: VAT, скидки, инвойсы, номера: правила владельца — `docs/rules/invoices.md`. До правки найди в нём своё (`rg -n "<функция, файл, слово экрана>" docs/rules`)
и прочитай абзац целиком: «Не возвращать», «Не ослаблять» — обязательны.
