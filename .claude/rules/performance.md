---
paths:
  - "app/src/db/**"
  - "app/src/domain/keepSame.ts"
  - "app/src/domain/remembered.ts"
  - "app/src/domain/stock.ts"
  - "app/src/features/board/JobRow.tsx"
  - "app/src/features/board/boardFresh.ts"
  - "app/src/features/job/LineDetail.tsx"
  - "app/src/features/money/LedgerTab.tsx"
  - "app/src/main.tsx"
  - "app/src/owner/app/main.tsx"
  - "app/src/services/chatIndex.ts"
  - "app/src/services/jpegEncode.ts"
  - "app/src/services/jpegEncode.worker.ts"
  - "app/src/services/orders.ts"
  - "app/src/services/sync/config.ts"
  - "app/src/services/tableCache.ts"
  - "app/src/styles.css"
  - "app/src/ui/SendDialog.tsx"
  - "app/src/ui/SimpleGrid.tsx"
  - "app/src/ui/backCloses.ts"
  - "app/src/ui/batched.ts"
  - "app/src/ui/calmQuery.ts"
  - "app/src/ui/firstRows.tsx"
  - "app/src/ui/firstScreen.ts"
  - "app/src/ui/hooks.ts"
  - "app/src/ui/lazy.tsx"
  - "app/src/ui/tapGuard.ts"
  - "app/src/ui/theme.ts"
---

Скорость и чтение базы: правила владельца — `docs/rules/performance.md`. До правки найди в нём своё (`rg -n "<функция, файл, слово экрана>" docs/rules`)
и прочитай абзац целиком: «Не возвращать», «Не ослаблять» — обязательны.
