---
paths:
  - "app/src/services/sync/**"
  - "app/src/features/settings/**"
  - "server/src/*.mjs"
  - "server/windows/**"
  - "app/src/db/syncHooks.ts"
  - "app/src/main.tsx"
  - "app/src/services/lanes.ts"
  - "app/src/services/media.ts"
  - "app/src/services/photoSize.ts"
  - "app/src/ui/PhotoViewer.tsx"
  - "app/src/ui/dbLost.ts"
  - "server/whatsapp/rows.mjs"
---

Сервер мастерской, синхронизация, файлы: правила владельца — `docs/rules/server-sync.md`. До правки найди в нём своё (`rg -n "<функция, файл, слово экрана>" docs/rules`)
и прочитай абзац целиком: «Не возвращать», «Не ослаблять» — обязательны.
