---
paths:
  - "app/src/ui/stack.tsx"
  - "app/src/ui/keyboard*.ts"
  - "app/src/features/more/**"
  - "app/src/domain/plateGlyphs.ts"
  - "app/src/domain/plateScan.ts"
  - "app/src/domain/uaePlate.ts"
  - "app/src/features/orders/carShot.ts"
  - "app/src/features/parts/Suppliers.tsx"
  - "app/src/features/quick/PlateScan.tsx"
  - "app/src/features/quick/QuickActions.tsx"
  - "app/src/owner/app/push.ts"
  - "app/src/services/plateGlyphRead.ts"
  - "app/src/services/plateReader.ts"
  - "app/src/services/plateRows.worker.ts"
  - "app/src/services/plateRowsOff.ts"
  - "app/src/ui/LiveCamera.tsx"
  - "app/src/domain/moreMenu.ts"
  - "app/src/features/settings/DeviceRows.tsx"
  - "app/src/ui/recentSections.ts"
  - "app/src/ui/camera.ts"
  - "app/src/ui/edgeSwipe.ts"
  - "app/src/ui/fieldFocus.ts"
  - "app/src/ui/lazy.tsx"
  - "app/src/ui/openRoute.ts"
  - "app/src/ui/typedValue.ts"
  - "app/src/ui/virtualHistory.ts"
---

Оболочка телефона и клавиатура: правила владельца — `docs/rules/phone-shell.md`. До правки найди в нём своё (`rg -n "<функция, файл, слово экрана>" docs/rules`)
и прочитай абзац целиком: «Не возвращать», «Не ослаблять» — обязательны.
