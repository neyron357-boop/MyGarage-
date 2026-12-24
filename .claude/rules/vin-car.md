---
paths:
  - "app/src/domain/barcode.ts"
  - "app/src/domain/carPhoto.ts"
  - "app/src/domain/vin.ts"
  - "app/src/domain/vinDecode.ts"
  - "app/src/domain/vinGlyphBook.ts"
  - "app/src/domain/vinGlyphs.ts"
  - "app/src/domain/vinRows.ts"
  - "app/src/features/ai/CarCheck.tsx"
  - "app/src/features/job/VinRead.tsx"
  - "app/src/services/carPhoto.ts"
  - "app/src/services/mulkiya.ts"
  - "app/src/services/vinAi.ts"
  - "app/src/services/vinDecode.ts"
  - "app/src/services/vinReader.ts"
  - "app/src/ui/PhotoViewer.tsx"
---

VIN, марка, техпаспорт: правила владельца — `docs/rules/vin-car.md`. До правки найди в нём своё (`rg -n "<функция, файл, слово экрана>" docs/rules`)
и прочитай абзац целиком: «Не возвращать», «Не ослаблять» — обязательны.
