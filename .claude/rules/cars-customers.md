---
paths:
  - "app/src/features/customers/**"
  - "app/src/features/docs/**"
  - "app/src/features/service/**"
  - "app/src/features/warranty/**"
  - "app/src/client/trust.ts"
  - "app/src/domain/batteryWarranty.ts"
  - "app/src/domain/clientDocs.ts"
  - "app/src/domain/complaint.ts"
  - "app/src/domain/drivers.ts"
  - "app/src/domain/nextStep.ts"
  - "app/src/domain/odometer.ts"
  - "app/src/domain/quickLists.ts"
  - "app/src/domain/regularService.ts"
  - "app/src/domain/sevenSegment.ts"
  - "app/src/features/job/ComplaintAi.tsx"
  - "app/src/features/job/Driver.tsx"
  - "app/src/features/job/Odometer.tsx"
  - "app/src/features/job/PrevVisit.tsx"
  - "app/src/services/clientDocs.ts"
  - "app/src/services/customerCard.ts"
  - "app/src/services/drivers.ts"
  - "app/src/services/mileage.ts"
  - "app/src/services/odometerReader.ts"
  - "app/src/services/regularService.ts"
  - "app/src/services/warranties.ts"
  - "app/src/ui/jobStep.ts"
---

Клиенты, сервис, гарантии, документы, водитель: правила владельца — `docs/rules/cars-customers.md`. До правки найди в нём своё (`rg -n "<функция, файл, слово экрана>" docs/rules`)
и прочитай абзац целиком: «Не возвращать», «Не ослаблять» — обязательны.
