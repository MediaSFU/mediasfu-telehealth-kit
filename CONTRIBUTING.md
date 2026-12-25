# Contributing

Before a PR run `npm ci && npm test && npm run typecheck` in `server/`, `npm ci && npm run build` in `web/`,
and `flutter analyze && flutter test` in `flutter/` if you touched the app.

Use made-up sample data only. Never commit `.env`, keys, real patient details,
recordings or visit notes. Keep consent rules intact: a declined recording also
turns off AI notes, and a doctor's edits are never overwritten by a late AI draft.
