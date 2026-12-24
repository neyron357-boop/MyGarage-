---
paths:
  - "app/src/features/diagnostics/**"
  - "scanner-android/**"
  - "server/src/scanner.mjs"
  - "app/src/domain/diagSummary.ts"
  - "app/src/domain/dtcAi.ts"
  - "app/src/domain/obdReport.ts"
  - "app/src/domain/scanDiag.ts"
  - "app/src/pdf/scanDiag.tsx"
  - "app/src/services/diagParts.ts"
  - "app/src/services/diagSummary.ts"
  - "app/src/services/dtcAi.ts"
  - "app/src/services/obd.ts"
  - "app/src/services/pdfText.ts"
  - "app/src/services/scanDiags.ts"
---

Диагностика: сканер LAUNCH и OBD: правила владельца — `docs/rules/diagnostics.md`. До правки найди в нём своё (`rg -n "<функция, файл, слово экрана>" docs/rules`)
и прочитай абзац целиком: «Не возвращать», «Не ослаблять» — обязательны.
