---
paths:
  - "app/src/features/orders/**"
  - "app/src/features/claims/**"
  - "app/src/domain/customerLine.ts"
  - "app/src/domain/debts.ts"
  - "app/src/domain/exifDate.ts"
  - "app/src/domain/flow.ts"
  - "app/src/domain/jobCopy.ts"
  - "app/src/domain/jobDay.ts"
  - "app/src/domain/jobHistory.ts"
  - "app/src/domain/jobStatus.ts"
  - "app/src/domain/stages.ts"
  - "app/src/features/board/PlaceSheet.tsx"
  - "app/src/features/customers/CustomerLine.tsx"
  - "app/src/features/job/Duplicate.tsx"
  - "app/src/features/job/JobDay.tsx"
  - "app/src/features/job/JobPage.tsx"
  - "app/src/features/job/PrevVisit.tsx"
  - "app/src/features/job/SupplierReturn.tsx"
  - "app/src/features/job/phase.tsx"
  - "app/src/features/money/PaymentSheets.tsx"
  - "app/src/services/customerLine.ts"
  - "app/src/services/flow.ts"
  - "app/src/services/jobCopy.ts"
  - "app/src/ui/boardView.ts"
---

Заказ: путь, статусы, день, копия: правила владельца — `docs/rules/job-flow.md`. До правки найди в нём своё (`rg -n "<функция, файл, слово экрана>" docs/rules`)
и прочитай абзац целиком: «Не возвращать», «Не ослаблять» — обязательны.
