---
paths:
  - "app/src/features/notify/**"
  - "server/src/push.mjs"
  - "app/public/push-sw.js"
  - "app/src/domain/notify.ts"
  - "app/src/domain/today.ts"
  - "app/src/owner/app/settings.tsx"
  - "app/src/services/news.ts"
  - "app/src/services/newsWatch.ts"
  - "app/src/services/notify.ts"
  - "app/src/services/push.ts"
  - "app/src/services/reminders.ts"
---

Уведомления и напоминания: правила владельца — `docs/rules/notifications.md`. До правки найди в нём своё (`rg -n "<функция, файл, слово экрана>" docs/rules`)
и прочитай абзац целиком: «Не возвращать», «Не ослаблять» — обязательны.
