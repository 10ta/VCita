# <img src="docs/logo.svg" width="28" height="28" align="top" alt=""> VCita

**English** · [简体中文](README.zh-CN.md)

A local-first spaced-repetition app for French expressions: runs in your browser, syncs to your own private GitHub repo.

![Back of a recognition card: the target expression highlighted in a sentence, meaning, frequency rank and fixed back zones](docs/assets/review.png)
*Back of a recognition card. The UI is in Chinese.*

Live: <https://vocabforge-dgx.pages.dev>. It opens empty; everything you add stays in your browser.

## Contents

- [Why VCita?](#-why-vcita)
- [Highlights](#-highlights)
- [Quick Start](#-quick-start)
- [Usage](#-usage)
- [Data & Privacy](#-data--privacy)
- [Deployment](#-deployment)
- [Configuration](#-configuration)
- [How It Works](#-how-it-works)
- [Project Structure](#-project-structure)
- [Development](#-development)
- [Limitations & Roadmap](#-limitations--roadmap)
- [Documentation](#-documentation)
- [Acknowledgements](#-acknowledgements)
- [License](#-license)

## 💡 Why VCita?

Flashcard apps test whether you recognise a word. A learner preparing for a writing and speaking exam needs more: to know which expression fits a situation, to produce it with the right preposition, and to tell it apart from look-alikes. VCita is built around the **expression**, not the word: one note holds an expression and its example sentences, and the app generates the cards that train each of those skills, scheduled with FSRS.

- ✅ Good fit: one learner (Chinese-speaking, learning French) who builds a personal deck of expressions from their own reading, mistakes and corrected essays, and wants it portable and free to host.
- ❌ Not a fit: shared or classroom decks, ready-made course content, or a UI in another language. Use Anki for those.

## ✨ Highlights

- **One note, several cards**: recognition, cloze, production (rewrite a plainer wording into the target expression) and contrast cards for confusable expressions.
- **Cards test the whole expression**: a single rule set blocks cards that highlight only part of it (`faire l'impasse {{sur}}`), leak the answer, or give away a contrast. Imported packs are checked by the same rules.
- **FSRS-6 scheduling**, with common words first and an even mix of new and due cards. SM-2 is still available.
- **Rich card backs from offline data**: usage, etymology, word family, plainer and stronger alternatives with CEFR levels, and noun gender with ending rules. Lexique, Wiktionnaire, RL-fr and FLELex ship with the site.
- **Expression groups**: "how else can I say this" recall on the card back, for writing.
- **No account, no server**: works offline in the browser; optional sync to a private GitHub repo you own.
- **Safety nets you don't have to think about**: daily and before-bulk-action snapshots with one-tap rollback, and automatic repair of review state after two devices reviewed the same card.

## 🚀 Quick Start

Requires Node.js 22 (see `.node-version`).

```bash
git clone https://github.com/10ta/VCita.git
cd VCita
npm install
npm run dev
```

Open http://localhost:5173 and choose **直接开始（仅存本机）** (start locally). Type an expression on the **添加** (Add) page and press Enter: a recognition card appears in **复习** (Review).

## 🧭 Usage

### Add cards

Write the expression once and add example sentences in plain text: the expression is marked automatically. A note becomes a production card when one of its sentences gets a plainer wording to rewrite. While you type, the form offers Wiktionnaire senses and examples, a condensed etymology and concept suggestions; each one is filled in only when you tap it. Bulk import takes one line per note.

→ [docs/GUIDE.md › 加卡](docs/GUIDE.md#加卡)

### Review

Press `Space` to reveal the answer and `1`–`4` to grade. On production cards you can type your answer first and compare it word by word. The back shows fixed zones (usage, other contexts, etymology, word family, alternatives, source), always in the same position. `?` lists all shortcuts.

→ [docs/GUIDE.md › 复习](docs/GUIDE.md#复习)

### Keep the deck clean

The library filters notes by problem: wrong highlight, missing content, confusable pairs, duplicates, cards you keep forgetting, and cards flagged ⚑ during review. Bulk actions then fix whole groups at once. Notes that fail a quality rule on import land in ⚑ 待修 (to fix) and stay out of review until fixed.

→ [docs/GUIDE.md › 质量规则](docs/GUIDE.md#质量规则) · [整理词库](docs/GUIDE.md#整理词库)

### Sync across devices

Settings → GitHub 同步: create a private repo and a fine-grained token, paste both, then tap 立即同步 (sync now). Other devices connect to the same repo to get the same data.

→ [docs/DATA.md › 连接 GitHub 数据仓库](docs/DATA.md#连接-github-数据仓库)

### Back up and roll back

Settings → 数据: export a `.json.gz` backup, or open **自动快照** (snapshots) and tap 恢复到这里 (restore to here) to roll the whole deck back to that moment.

→ [docs/DATA.md › 无感的边界处理](docs/DATA.md#无感的边界处理)

## 🔒 Data & Privacy

| What | Where | Synced |
|---|---|---|
| Notes, cards, review logs, decks, settings | Browser IndexedDB (`vcita`) | ✅ to `VCita/*.json.gz` in your repo |
| GitHub repo, branch, directory, token | IndexedDB, this device only | ❌ (never in backups) |
| Snapshots, audio cache, lookup cache | IndexedDB, this device only | ❌ |
| UI preferences, reminder timestamps | `localStorage`, this device only | ❌ |

- Without a repo, VCita runs in **local mode**: everything works, but the data exists only in this browser. The app asks for persistent storage and reminds you to sync or export.
- The token needs only **Contents: Read and write** on that single repo. Fine-grained tokens can't be limited to a directory, so the token can read the whole repo. To revoke it, go to GitHub → Settings → Developer settings → Fine-grained tokens.
- Network calls: `api.github.com`, or this site's `/api/gh` relay when GitHub is unreachable directly (sync); Google Translate and MyMemory (meanings); Microsoft Edge neural voices via `/api/tts`, with Google TTS as fallback (audio); `fr.wiktionary.org` (lookups). The relays forward requests and store nothing.

> [!WARNING]
> Browser storage is per site address: `*.pages.dev` and `*.vercel.app` hold separate data. On a new address, use 从 GitHub 数据仓库恢复 (restore from repo).

## 🚢 Deployment

Static Vite build with no environment variables. Pushing to `master` redeploys both hosts.

### Cloudflare Pages

- Build command: `npm run build`
- Output directory: `dist`
- `functions/api/tts.js` and `functions/api/gh.js` deploy automatically as Pages Functions.

### Vercel

- Framework preset: Vite. Build command: `npm run build`. Output directory: `dist`.
- `api/tts.js` (Node function) and `api/gh.js` (Edge Function) deploy automatically.

### Verify

Open the site and you should see the first-run screen. `https://<site>/api/tts?q=bonjour&tl=fr` should return an mp3 with the response header `X-TTS-Engine: edge` (`google` means Microsoft refused the host and the fallback is reading). A blank page means the build step was skipped.

→ Step-by-step setup and the full checklist: [docs/DEPLOY.md](docs/DEPLOY.md)

## 🔧 Configuration

No environment variables or config files. Everything is set in the app and takes effect immediately:

| Where | What | Scope |
|---|---|---|
| Settings → 每日 / 出卡顺序 / 记忆算法 | New cards per day, order, FSRS retention and parameters | Synced (`profile.json`) |
| Settings → 界面 | Back-zone headings, gender underline, cloze letters, add-page defaults | Synced |
| Settings → GitHub 同步 | Repo, branch, data directory (default `VCita`), token, auto-sync | This device |
| Settings → 牌组 | Decks and their languages | Synced |

Every option is described in place in the app, with its default. The scheduling options are explained in [docs/ALGORITHM.md](docs/ALGORITHM.md).

## 🧠 How It Works

```mermaid
flowchart LR
  UI[React UI] --> DB[(IndexedDB<br/>notes · cards · logs)]
  DB --> Q[Queue + FSRS]
  DB <--> S[Sync engine]
  S <-->|Git Data API| GH[(Your private repo<br/>VCita/*.json.gz)]
  S -.->|fallback| R[/api/gh relay/]
  UI -.-> D[Offline dictionaries<br/>lazy, chunk-parsed]
  DB --> SN[(Local snapshots)]
```

- **Note → cards → review logs** → content is written once; each card type is a view of the same note, so fixing a note fixes every card.
- **Memory state is replayed from logs** → switching FSRS/SM-2 or changing parameters never rewrites data, and undo is just a tombstone.
- **Last writer wins per record, with deterministic files** → one commit per sync, readable diffs in Git, and no server to run.
- **One quality rule set at every entry point** → the editor, imports, library filters and the pack checker always agree.
- **Static data over generated data** → alternatives, levels, etymology and gender come from bundled dictionaries, so cards stay consistent and work offline.

→ Algorithms: [docs/ALGORITHM.md](docs/ALGORITHM.md) · sync format and edge cases: [docs/DATA.md](docs/DATA.md)

## 📁 Project Structure

```text
.
├── src/
│   ├── schema/      # zod schemas (v2) and file migrations
│   ├── db/          # Dexie database, all writes, hooks, snapshots, merge repair
│   ├── quality/     # card quality rules and the import gate
│   ├── srs/         # FSRS-6 / SM-2, queue, forecast, relations (pure functions)
│   ├── sync/        # GitHub sync engine, file serialization, settings UI
│   ├── io/          # backup import/export, bulk import, LWW merge
│   ├── lib/         # time, speech, dictionaries (gender/, wikt/, alts/), etymology, concepts
│   ├── features/    # pages: review, library, add, frames, stats, settings; note form
│   └── ui/          # shared components, hotkeys, preferences
├── functions/api/   # Cloudflare Pages Functions: TTS proxy, GitHub relay
├── api/             # Vercel Functions: same two endpoints
├── shared/          # Edge read-aloud protocol and voice list, shared by the TTS proxies and the app
├── scripts/         # build the offline dictionary files; probe-voices.py regenerates the Edge voice list
├── tests/           # Vitest, incl. in-memory GitHub, audit, pack check, benchmark
└── docs/            # guide, algorithms, data & sync, deployment, data sources
```

## 🔨 Development

```bash
npm run dev         # dev server on http://localhost:5173
npm test            # unit tests
npm run build       # type check + production build into dist/
npm run check-pack  # VCITA_PACK=<pack.json> — check an import pack against the quality rules
npm run audit       # VCITA_EXPORT=<export> — run every rule over a full export
npm run fixme       # VCITA_EXPORT=<export> — list ⚑ flagged notes with their cards and related notes
npm run data-edit   # VCITA_DATA=<sync data folder> VCITA_EDIT=<edit.json> [VCITA_WRITE=1] — edit the synced data directly (fix notes, add notes, clip basket), checked against the quality rules
npm run bench       # VCITA_BENCH=1 — timings for answer, queue, sync serialization, parsing
```

Release: `./update.sh` runs tests and the build, then pushes `master`. Both hosts deploy automatically. Changes are applied as patches with `git am -3`. Conventions and invariants for code changes are in [AGENTS.md](AGENTS.md).

## 🚧 Limitations & Roadmap

- Chinese UI only; French is the only language with dictionary support (other decks work without the extras).
- If two devices edit the same note between two syncs, the newer whole note wins and the other device's field edits are lost, with no warning.
- Not a PWA yet: no install-to-home-screen, and the card back gets long on phones.

| Area | Status |
|---|---|
| Data safety | ✅ Daily and before-action snapshots with rollback; review-state repair; clock-skew guard |
| Quality rules at entry | ✅ One rule set in the editor, imports, library and `check-pack` |
| In-app card adding | ✅ Wiktionnaire senses and examples, etymology and concept suggestions |
| Performance | ✅ Per-card memory on review, pages split from the main bundle, chunked dictionary parsing, cached sync hashes |
| Mobile & offline (PWA) | Next |
| Layered card back (answer first, details on demand) | Planned |
| Learning-effect feedback (production accuracy trend, recurring mistakes) | Planned |

## 📚 Documentation

- [docs/GUIDE.md](docs/GUIDE.md): User guide in Chinese, covering adding cards, card types, quality rules, review, library filters, statistics and the full feature list.
- [docs/ALGORITHM.md](docs/ALGORITHM.md): FSRS-6 and SM-2 details, new-card order and quota split, backlog spreading.
- [docs/DATA.md](docs/DATA.md): Connecting GitHub, what one sync does, file layout, merge rules, snapshots and edge-case handling.
- [docs/DEPLOY.md](docs/DEPLOY.md): Cloudflare Pages and Vercel setup step by step, plus the post-deploy checklist.
- [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md): Bundled dictionary files, how to regenerate them, and their licenses.
- [AGENTS.md](AGENTS.md): Commands, invariants and gotchas for AI coding agents.

## 🙏 Acknowledgements

- [FSRS](https://github.com/open-spaced-repetition/fsrs-rs): the scheduling model and reference implementation.
- [Lexique 3](http://www.lexique.org) (CC BY-SA 4.0) and Lefff (LGPL-LR): word frequency, gender and conjugations.
- [Wiktionnaire](https://fr.wiktionary.org) via [kaikki.org](https://kaikki.org) / wiktextract (CC BY-SA 4.0): paronyms, synonyms, word families, etymology.
- [RL-fr](https://hdl.handle.net/11403/lexical-system-fr) (ATILF, CC BY 4.0) and [FLELex](https://cental.uclouvain.be/cefrlex/flelex/) (CENTAL, CC BY-NC-SA): alternatives and CEFR levels.

## 📄 License

<!-- TODO: no LICENSE file in the repo yet; pick a code license (TimeEncre uses MIT) and add it. -->
The code has no license file yet. The bundled dictionary data keeps the upstream licenses listed in [docs/DATA-SOURCES.md](docs/DATA-SOURCES.md).
