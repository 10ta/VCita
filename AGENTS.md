# AGENTS.md

## Project overview

- VCita: local-first spaced-repetition app for French expressions; static site, data in IndexedDB, optional sync to the owner's private GitHub repo. Human docs: [README.md](README.md), user guide [docs/GUIDE.md](docs/GUIDE.md).
- Type: static web app (B). Deployed by pushing `master` to Cloudflare Pages and Vercel; the only server code is two proxies (`functions/api/*.js` on CF, `api/*.js` on Vercel; the TTS proxy's Edge read-aloud protocol lives in `shared/edgeTts.js`).
- Stack: TypeScript, React 19, Vite 8, Dexie 4, zod 4, Vitest with fake-indexeddb. Node 22 (`.node-version`).
- UI language: Chinese only (strings are plain Chinese literals, no i18n layer).

## Commands

| Task | Command |
|---|---|
| Install deps | `npm install` |
| Dev server | `npm run dev` (http://localhost:5173) |
| Test | `npm test` |
| Single test file | `npx vitest run tests/quality.test.ts` |
| Type check | `npx tsc --noEmit -p .` |
| Build | `npm run build` (type check + `vite build`, output `dist/`) |
| Check an import pack | `VCITA_PACK=<pack.json> [VCITA_EXPORT=<export>] npm run check-pack` |
| Audit a full export | `VCITA_EXPORT=<export.json(.gz)> npm run audit` |
| List ⚑ flagged notes to fix | `VCITA_EXPORT=<export> [VCITA_OUT=<report.json>] npm run fixme` (each note, the card the comment is about, card states, notes mentioned in the comment, same root / cluster / contrast group / concept) |

`VCITA_EXPORT` is an export file or the sync data folder itself (e.g. `MesDonnees/VCita`, read through `applyRemoteFile` like a sync pull). To use the remote state without touching a checkout: `git -C <data repo> fetch && git -C <data repo> archive origin/main VCita | tar -x -C <tmp>`.
| Benchmark | `VCITA_BENCH=1 [VCITA_NOTES=3000 VCITA_LOGS=60000] npm run bench` |
| Deploy | `./update.sh` (tests + build, then push `master`; hosts build it) |

No linter config; match the surrounding style (2-space indent, single quotes, semicolons). Code comments are in Chinese.

## Repository map

- `src/schema/` — zod schemas (`v2.ts`), file migrations (`index.ts`), note validators (`validate.ts`).
- `src/quality/` — `rules.ts` is the single card-quality rule set (levels block / warn / hint); `gate.ts` flags imported notes into ⚑ 待修. Any new card check goes here, not into a page.
- `src/db/` — Dexie DB (`db.ts`, local index versions), all writes (`actions.ts`), batch lookups by index (`query.ts` `whereIn`: use it instead of `anyOf` for lists that can reach hundreds of keys), shared live stores and hooks (`live.ts`, `hooks.ts`), snapshots (`snapshots.ts`), merge repair (`safety.ts`).
- `src/srs/` — FSRS-6 / SM-2 (`fsrs.ts`, `scheduler.ts`), queue (`queue.ts`), forecast, relations. Pure functions.
- `src/sync/` — GitHub REST (`github.ts`), deterministic files + cross-session SHA cache (`files.ts`), engine (`engine.ts`), UI.
- `src/io/` — backup bundle import/export (`bundle.ts`, `pack.ts`), LWW merge (`merge.ts`), bulk lines.
- `src/lib/` — time zone / study day (`time.ts`), speech + translation, dictionaries (`gender/`, `wikt/`, `alts/`), chunked parsing (`chunked.ts`), etymology condenser (`etymShort.ts`), concept suggestions (`conceptSuggest.ts`), concept table (`concepts.ts`).
- `src/features/` — pages (`review/`, `library/`, `add/`, `frames/`, `stats/`, `settings/`), note form (`noteform/`), card faces and back zones. Only the review page is in the main bundle; the others are `lazy()` in `App.tsx`.
- `shared/edgeVoices.js` — the full Edge voice list (generated from edge-tts `list_voices()` plus voices that work but are unlisted), default voice per language, `resolveVoice`; shared by the proxy and the voice picker (`src/features/VoicePicker.tsx`, settings + review toolbar; choice in `prefs.voices`, per device). Typed by `edgeVoices.d.ts`.
- `shared/edgeTts.js` — Microsoft Edge read-aloud protocol (Sec-MS-GEC token ported from Python edge-tts, SSML, frame parsing) and the whole `/api/tts` handler; both hosts only inject their WebSocket. Plain JS, imported by the functions and `tests/edge-tts.test.ts`.
- `tests/` — Vitest; `fakeGithub.ts` is an in-memory GitHub; `qualityReport.ts` loads dictionaries in Node for audits.

## Architecture & invariants

- Every mutation sets a fresh `updatedAt` via `bumpIso`; merges (sync and import) are last-writer-wins per record in `mergeLww`, which also clamps timestamps more than 1 h in the future.
- Deletes are tombstones (`deleted: true`), never hard deletes of synced rows.
- FSRS memory state is never stored: it is replayed from a card's logs (`replayMemory`). The review page uses `useCardMemory` (one card); only library/settings use `useMemories` (cached per card).
- After pulling remote files or importing a bundle, `reconcileCards` repairs cards whose state lags their newest live log. Keep `lastReviewedAt` semantics intact (set on answer, untouched by reset/undo).
- Sync files are deterministic (`KEY_ORDER` in `files.ts`); add new fields to `KEY_ORDER`. Changing `KEY_ORDER` or the schema version invalidates the persisted SHA cache automatically (salt).
- New synced collections get their own file; data files carry `schemaVersion` and migrate through `src/schema/index.ts`.
- Quality rules: editor blocks on `block`; imports via the UI call `importBundle(raw, { gate: true })`; sync, snapshot restore and audits never gate. Rule-written fix items start with `规则：` and are removed on a successful save.
- Bulk / destructive UI actions are wrapped in `withSnapshot(label, fn)`.
- Large dictionary files load lazily and parse with `parseChunked`; don't add synchronous `text.split('\n')` loops over them in app code.

## Do not

- Do not add a backend, analytics or third-party scripts beyond the existing translation / TTS (Edge read-aloud via `/api/tts`, Google fallback) / Wiktionnaire calls.
- Do not store the GitHub token anywhere but the `syncConfig` meta row; never export it.
- Do not use `force: true` on ref updates or rewrite the data repo's history.
- Do not change a data-file shape without a schema version, migration and tests.
- Do not compute card quality checks outside `src/quality/rules.ts`.
- Do not commit `dist/`, `node_modules/` or user data exports.

## Config & secrets

- No environment variables. Settings live in IndexedDB (`meta`), synced via `profile.json`; per-device: sync config, prefs (`localStorage`), snapshots and caches. Table: [README → Data & Privacy](README.md#-data--privacy).
- Testing real sync needs a throwaway private repo and a fine-grained token with `Contents: Read and write`; unit tests use `tests/fakeGithub.ts`.

## Deployment & environments

- Production: Cloudflare Pages and Vercel, both building `master` with `npm run build` → `dist/`. Details: [docs/DEPLOY.md](docs/DEPLOY.md).
- The owner applies changes as one patch: `git am -3 *.patch && rm *.patch && git push && ./update.sh`. Commit as `10ta <84114181+10ta@users.noreply.github.com>`, Conventional Commits in English.
- Rollback: `git revert <commit>` and push.

## Before you finish

- [ ] `npm test` passes.
- [ ] `npm run build` passes.
- [ ] Docs synced: user-visible behavior → `docs/GUIDE.md`; sync/data → `docs/DATA.md`; scheduling → `docs/ALGORITHM.md`; commands, structure or highlights → **both** `README.md` and `README.zh-CN.md` (same H2/H3 and code blocks) and this file.
- [ ] If card rules changed, the `vcita-cards` skill used to generate packs should match (`npm run check-pack` is the shared check).

## Gotchas

- When Edge audio stops (`X-TTS-Engine: google` on `/api/tts`), compare `shared/edgeTts.js` with the latest Python edge-tts (`constants.py`, `drm.py`) and regenerate the token samples in `tests/edge-tts.test.ts` from it. Audio cache keys are `<voice>|<lang>|<text>` (`audioKey` in `src/lib/speech.ts`); `/api/tts` takes `v=<voice>` and falls back chosen → default voice → Google, reporting `X-TTS-Voice`. To refresh the voice list, regenerate `shared/edgeVoices.js` with the latest edge-tts and probe unlisted names by synthesizing.
- CF Workers deliver binary WebSocket frames as `Blob`, Node as `ArrayBuffer`; `synthesize` handles both.
- Tests needing IndexedDB must `import 'fake-indexeddb/auto'` first.
- `localFiles` runs after every write (pending badge); it relies on the per-file signature (`id + updatedAt`) — a content change without a new `updatedAt` will not be pushed.
- `importBundle` only gates notes the merge actually writes (new or newer); a fix pack must carry an `updatedAt` later than the local note (including the bump the gate itself made).
- `pickSentence` skips alt sentences that mark only part of the lemma for recognition/contrast cards; the `face` rule mirrors that.
