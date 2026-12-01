# Saras - Mandarin Learning App

React + TypeScript web app for learning Mandarin with adaptive quiz practice, modality-level tracking, and cloud sync. Live at [mandarin.thawani.co](https://mandarin.thawani.co) (sign-in is invite-only; the code here is open to read and self-host).

<p align="center"><a href="docs/media/saras-demo.mp4"><img src="docs/media/saras-demo.webp" width="360" alt="Saras demo video, playing silently with captions"></a><br><sub><a href="docs/media/saras-demo.mp4">Watch with sound</a> · street footage: AmbienceX, CC BY 3.0, via Wikimedia Commons</sub></p>

## Agent Operating Instructions (Read First)

Future agents: this file is intentionally operational. It is the first map for where to edit code safely.

1. Always read `.cursorrules` and `README.md` before making changes.
2. Keep this README at or below **400 lines**. If an edit would exceed 400, rephrase or trim other sections judiciously — never just append.
3. **Only update README for major changes** (new features, new failure modes, architecture shifts, schema changes) — not minor bug fixes, style tweaks, or tuning knobs. Docs are layered: README holds stable contracts, architecture, and safety; module docstrings hold volatile implementation (quiz heuristics, ML thresholds, syntax templates); script headers hold run instructions. Update the lowest layer that fits, then README pointers. If a section feels outdated, propose doc updates in the same task.
4. Document known failures/incidents and any mitigation steps. When scripts change (build, data extraction, sync tooling, ML analysis), update "Script Behavior".
5. Never run risky DB migrations without explicit user confirmation and backup strategy.
6. All new UI follows "UI and Interaction Design" by default — chunky buttons, entrance animations, haptics, semantic color, and zero layout shift. It is a contract, not a style suggestion.
7. **Only work pushed to `main` counts.** The site deploys from `main`, so anything on a feature branch, committed-but-unpushed, or left uncommitted is sloppy, inaccessible work the user cannot see or test. A task is not done until it is on `main` and pushed. Do not stop at a local commit or leave changes on a side branch — always finish by pushing to `main` and confirming the deploy will pick it up soon.

### MCP Supabase Access Policy

Two Supabase MCP servers are configured (in `~/.cursor/mcp.json`):

- **`supabase-read`** (`?read_only=true`): mutations are rejected server-side, so it is safe for autonomous use. Prefer it for all reads — exploration, ML exports, debugging, schema inspection. Its `execute_sql` is safe to allowlist in Cursor.
- **`supabase-admin`**: full read/write. **Always require explicit user approval** and never allowlist its write tools (`execute_sql`, `apply_migration`, `deploy_edge_function`). Escalate here only to write data (see "Database and Migration Safety").

### Communicating with the User

Reference Chinese words by **pinyin** by default (e.g. "nǚ'ér" not "daughter"), using **hanzi** only to disambiguate (的/地/得 all read "de"). Everything else in **English**. The user is a learner — do not default to hanzi-heavy output.

---

## Product Goals and Core Rules

### Learning Philosophy

Keep users around a ~70-80% quiz success range. Track knowledge per modality (`character`, `pinyin`, `meaning`, `audio`). Reward recovery: wrong answers reduce score less than correct answers increase it. Show progress clearly (overall + per modality).

### Critical Concept: Known vs Unknown Words

Binary categories only: **known** (checkbox checked) is in the Revise/Quiz pool, **unknown** (unchecked) is not. Stored as `user_progress.paused` — `!paused` is the pool. This is the primary anti-overwhelm mechanism. Do not silently alter this behavior.

---

## App Surfaces and Where to Edit

### Main Tabs

- `Vocabulary`: browse words, toggle known/unknown. Filterable by chapter and part of speech (PoS). "For today" buttons let you send a filtered subset to Quiz/Study as a temporary session filter.
- `Study`: passive flashcards (self-paced). Supports temporary "for today" filters set from the Vocab page.
- `Quiz`: active MCQ + syntax tile-ordering exercises + LLM trivia interstitials + scoring + attempt logging. Syntax exercises are interleaved based on the Syntax Frequency setting (0-3). Supports temporary "for today" filters set from the Vocab page.
- `Pinyin`: pronunciation practice on known vocab. **Listen** = audio quiz with 6 pinyin options; **Speak** = see pinyin, speak, compare with TTS, self-rate.
- `Chat`: LLM tutor (Claude via Netlify Function). Can add/pause/delete vocabulary words via tool calling. Assistant replies render GitHub-flavored markdown, including tables (useful for pinyin/meaning lists) — wide tables scroll horizontally. The thread is a single rolling conversation in localStorage, capped at 50 messages (see "Chat History (Not Shipped)").
- `Profile`: progress charts + settings.

**Hidden dev routes** (not in the navbar): `/mascot` renders every Saras pose/gesture for tuning; `/trivia` generates trivia cards on demand without playing a quiz. Both are prototyping harnesses, not user surfaces.

### High-Value Files

- `src/App.tsx`: app composition and top-level routing, streak wiring.
- `src/components/Navbar.tsx`: tab navigation + global streak badge.
- `src/pages/ProfilePage.tsx`: progress dashboard, streak recovery, and all settings.
- `src/hooks/useStreak.ts`: streak calculation (from quiz_attempts + per-day goal via `src/lib/streakGoal.ts`).
- `src/lib/streakGoal.ts`: per-day streak goal + the streak engine (`computeStreak`).
  - **Per-day goal**: the goal stored in `daily_goals` if present, else inferred by "always pick the larger candidate goal {50,30,20}" so lowering the daily setting can never retroactively inflate a streak.
  - **Carry-forward banking**: extra goals completed in a day bank "freezes" that carry forward chronologically and cover later missed days (unlimited).
  - **Recovery**: a streak-breaking miss (empty bank) stays recoverable for `RECOVERY_WINDOW` (20) days — extra quizzes beyond the daily goal pay off the gap and reconnect the prior run. Only offered when a real prior streak exists. `computeStreak` reports `recoverableStreak` and `quizzesNeeded`; Profile renders this as "do N quizzes today".
  - **Recovery order is oldest-gap-first**, since the oldest pending gap is the one closest to expiring out of the window. Paying the newest gap first (the behaviour until Sep 2026) left an older hole to expire as permanently broken, which severed the chain behind it and silently shrank the streak the user could ever restore. Expiry is evaluated before extras are spent, so extras are never wasted on an already-dead gap.
- `src/pages/VocabularyPage.tsx`: vocabulary list, filters, toggle flow.
- `src/pages/StudyPage.tsx`: flashcard behavior.
- `src/pages/QuizPage.tsx`: question lifecycle, mixed MCQ + syntax session, correctness UI (post-answer: all options reveal full character/pinyin/meaning), logging controls.
- `src/components/SyntaxExerciseCard.tsx`: tile-reordering syntax exercise UI (used inline in Quiz).
- `src/pages/PinyinPage.tsx`: pinyin chart reference + listen/speak practice modes.
- `src/data/pinyinChart.ts`: complete pinyin syllable grid data and character-to-TTS mapping.
- `src/pages/ChatPage.tsx`: LLM tutor chat UI (useChat hook, tool rendering, vocab context injection, `MessageMarkdown` renderer with `remark-gfm` tables).
- `src/components/TriviaCard.tsx` + `src/lib/triviaService.ts`: trivia card UI and fetch/rank client (see "Trivia Cards").
- `netlify/functions/chat.ts`: Netlify Function — streamText, 4 vocabulary tools.
- `netlify/functions/trivia.ts`: Netlify Function — generateObject for trivia generation + ranking.
- `netlify/functions/_model.ts`: shared provider selection for both functions (see "LLM Provider").

### State and Domain Logic

- `src/stores/vocabularyStore.ts`: concept state and vocabulary lifecycle.
- `src/stores/settingsStore.ts`: focus weights, UI and quiz settings, theme pinning.
- `src/stores/todayFilterStore.ts`: ephemeral in-memory filter (PoS/chapter) for temporary quiz/study sessions. Resets on page refresh.
- `src/utils/knowledge.ts`: knowledge update math. `src/utils/quiz.ts`: question selection and option generation. `src/utils/syntax.ts`: template-driven sentence generation.
- `src/services/ttsService.ts`: speech playback. `src/services/hapticService.ts`: vibration feedback patterns (see "UI and Interaction Design").

### Cloud/Sync Layer

- `src/lib/supabase.ts`: Supabase client. `src/lib/syncService.ts`: sync orchestration.
- `src/lib/quizService.ts`: quiz attempt writes and related persistence.
- `src/lib/pwaReminderService.ts`: push subscription CRUD, schedule read/write, enable/disable.
- `src/types/database.ts`: DB schema typing contracts.

---

## Change Velocity Map

High-churn: `QuizPage`, `quiz.ts`, settings stores, `SyntaxExerciseCard`/`syntax.ts`, ML scripts, `App.tsx`/`Navbar`. Stable contracts: known/unknown semantics, modality model, sync guarantees, migration safety, UI interaction defaults. Experimental behavior → module docs first, README at principle level.

---

## Data Model (What Must Stay Consistent)

### Vocabulary Data Flow (READ THIS BEFORE TOUCHING VOCAB)

**Supabase `vocabulary` table is the single source of truth.** `src/data/hsk1_vocabulary.json` is kept for reference/scripts but is NOT imported at runtime.

On login, `loadFromCloud` fetches `user_progress JOIN vocabulary` (including `category`). localStorage caches concepts for instant boot; Supabase overwrites stale cache. The cache is tagged with the user id it was loaded for, and sync only uploads when that matches the signed-in user. Custom words use `source: 'chat'` and are first-class — they work in Quiz, Study, Syntax, and Vocab identically to HSK1 words.

**To add new vocabulary:** insert into the Supabase `vocabulary` table (required: `word`, `pinyin`, `part_of_speech`, `meaning`, `chapter`, `source`, `category`). Users can also add words via the Chat tab or a Trivia card suggestion (stored as `source: 'chat'`).

**A `vocabulary` row alone is invisible — `user_progress` is what the app reads.** `loadFromCloud` selects *from* `user_progress`, so a word with no progress row for that user is neither known nor unknown: it never appears in Vocabulary and can never be quizzed, with nothing in the UI hinting it exists. `saveToCloud` only upserts progress for words already in local state, so it never backfills. A raw SQL insert into `vocabulary` therefore needs a matching `user_progress` insert per user (`knowledge` 50, all four modalities at 70, `paused` false is the convention `addCustomWord` uses). 97 such orphans accumulated this way (Sep 18 2026) and were backfilled as known. **`addCustomWord` now writes both rows itself** — reusing a catalog row matched on word + pinyin (never word alone: 地 is both *de* and *dì*) and upserting progress with `ignoreDuplicates` so re-adding never resets earned knowledge. Leaving the progress row to the debounced sync is what let accepted Chat and trivia words vanish on the next app open.

**Sync resolves a concept to its vocabulary row by `concept.id` first.** Every `Concept` already carries the vocabulary UUID, so `resolveVocabularyId` trusts it before falling back to word/pinyin/meaning text matching. The text fallbacks exist for legacy local caches but cannot separate homographs — 地 is both *de* (particle) and *dì* (ground), so the old word-only fallback bailed out as "ambiguous" and silently dropped it from every sync. That cost five chat-added words (*dì*, *bù shǎo*, *dǒng*, *bù dǒng*, *bù zhīdào*). Unresolvable words now come back in `SyncResult.skippedWords` instead of only a console warning.

**Concept** (client-side): static vocab fields (including semantic `category`) + per-modality knowledge/attempt metadata + overall knowledge (weighted average) + paused/selection state.

**Quiz Attempt** (analytics + ML): vocabulary id, question/answer modalities, selected option, correctness, difficulty context, knowledge snapshot. Do not remove fields without migration and analytics review.

---

## Quiz and Knowledge Behavior

### 12 Task Directions

All modality pairs are supported (e.g., `character -> meaning`, `audio -> pinyin`). **Trivial pair penalty**: `pinyin ↔ audio` directions get a 95% weight reduction because pinyin directly encodes pronunciation.

### Knowledge Update Formula

Answer modality gets the full update rate, question modality partial recognition credit (half-strength). Correct: +25% of the remaining distance to 100. Incorrect: −17.5% of current value. The asymmetry rewards recovery and should only change with an explicit product decision.

### Quiz Logging Flow

User answers, the UI shows the result, and the attempt logs asynchronously on the next-question transition. "Don't log" skips accidental/lucky guesses. If changing this flow, update analytics expectations and user-facing copy.

### Difficulty and Prediction Guidance

- **Difficulty** (easy/hard/expert, Profile → Quiz Settings) drives distractor trickiness, and also supplies the *default* word selection via `selectionForDifficulty` (`easy` → random, otherwise → weak). **Which words** (Profile → Quiz Settings) overrides that default; `QuizPage` reads the stored `quiz.questionSelection` and only falls back to the difficulty-derived value when nothing valid is stored. Until Sep 2026 `QuizPage` overwrote the stored value unconditionally, so the setting was dead and every non-easy user was pinned to `weak`.
- **Selection-time knowledge decay**: `effectiveKnowledge` in `knowledge.ts` virtually fades stale "mastered" words toward a floor (default ~1.5 pts/idle day, floor 40) so they resurface in hard/expert selection. This decay is NOT persisted — it never writes to `user_progress`, only influences which words are picked.
- **Untested words need a handicap against decay** (`UNTESTED_PRIORITY_BONUS` in `quiz.ts`). A practised word's score is evidence that decay then drags to the floor of 40; an untested word's score is only a chapter-based guess that never decays, because decay keys off `lastAttempt`. Comparing them directly meant any word idle ~20 days outranked every word never seen, so newly added vocabulary could never enter rotation — measured on a real 478-word account, the highest-ranked untested word sat 111th, unreachable at 20 cards/session. `weak` selection therefore adds a flat bonus for words with zero attempts across the focused modalities. The bonus must exceed the worst-case prior-to-floor gap (70 − 40) by more than the ±10 random jitter. It is self-limiting: one attempt and the word rejoins normal ranking.
- Difficulty/strategy behavior changes often; treat `src/utils/quiz.ts` as source-of-truth. Keep README to intent and invariants; put exact heuristics, scoring formulas, and ML decision boundaries in code docstrings next to the implementation.

### Distractor Selection

MCQ distractors are scored by multiple signals (see `selectDistractors` in `quiz.ts`):

- **Semantic category** (`category` field in vocabulary JSON): same-category words are strongly preferred in hard/expert mode (e.g., 爸爸 draws 妈妈/儿子, not 桌子/学校).
- **Character structure**: words with matching repetition patterns (AA like 爸爸/妈妈/谢谢) are preferred as distractors for each other, preventing the "spot the doubled character" shortcut.
- POS match, chapter proximity, word length, pinyin similarity, knowledge proximity (expert). All difficulties use 4 options. Easy mode inverts most signals to make wrong answers obviously different.
- **Synonym disambiguation**: words sharing an English meaning (但是/可是 "but", 会/能 "can", 分/分钟 "minute", 些/少/一点儿) carry differentiated glosses so each meaning is unique. `hasCollision` is exact-string match on the answer-modality value, so disambiguation must live in the gloss, not the code — and it only catches *exact* duplicates, so near-duplicates ("day after tomorrow" vs "the day after tomorrow") sail through and are worse than identical ones.

**Glosses are quiz prompts, not dictionary entries** (audit applied to prod Sep 7 2026 — `content/vocab_fixes_20260828.py` is the idempotent source of truth; it rewrites the JSON and emits the SQL). A `meaning` may contain no hanzi (儿 shipped as "child; diminutive suffix (e.g., 一点儿, 那儿)", printing the answer inside a meaning→character prompt), no romanised pinyin (者 shipped as "-er", which reads as *ér* = 儿), and no jargon — "counting word for books", never "MW"/"measure word"/"marker". Distinguish senses rather than restating them: 少 "few; not many" vs 些 "several; some" are identical in English, and both sat at ~52% against an 89% baseline with a symmetric 9-for-9 swap between them. **Verify the gloss in Supabase, not the JSON** — the two drifted, and README plus `hsk1_vocabulary.json` documented 会/能 and 但是/可是 disambiguations that were never written to the DB, so the app served bare "can"/"but" for months. **Collisions regrow**: Chat-added words bypass this audit, and 可以 arrived mid-cleanup as "can, may, be allowed to", re-colliding with 能 until the pair was re-split three ways (会 learned skill / 能 physically able / 可以 permitted). Same-character rows with *different* pinyin (地 de vs dì) are distinct words, not duplicates — never dedupe on `word` alone.

---

## Storage, Sync, and Offline Behavior

### Hybrid Persistence, Sync, and Offline

Local: `localStorage` for immediate state/preferences. Cloud: Supabase for signed-in users. Notable local key: `langseed_quiz_completed` (daily flag). Streak is computed purely from `quiz_attempts`. Debounced sync after quiz actions; immediate on hide/unload. Cloud can overwrite stale local cache on startup. App works offline with local cache; sync resumes on reconnect. Test offline mode: `?offlineTest=1`.

### PWA Caching

`netlify.toml` sets no-cache on `index.html`/`sw.js`/`manifest.webmanifest`; hashed assets cached forever. SW uses network-first for navigation. Auto-reloads on new SW version. Bump `SW_VERSION` in `public/sw.js` for SW behavior changes. PWA icons use marigold Saras on duo green (`public/saras-icon.svg` → `icon-192/512.png`); regenerate PNGs from the SVG if the character art changes.

### PWA Push Notifications

Per-device daily reminders via Web Push API. Key files: `pwaReminderService.ts` (client CRUD + SW updates), `supabase/functions/send-reminders/index.ts` (Edge Function), `public/sw.js` (push/click/withdraw handlers). Auto-withdraw on quiz completion via `clearNotifications()`. Key table: `push_subscriptions` (`reminder_hour_local`, `reminder_minute_local`, `reminder_timezone`, `last_sent_at`, `is_active`). Env: `VITE_VAPID_PUBLIC_KEY` (client), `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` (Edge Function secrets).

Migrations (apply in order): `20260213162000` (table + RLS), `20260213230500` (schedule columns), `20260324120000` (pg_cron + pg_net). Cron calls Edge Function every 5 min via service role key in Vault. Verify: `select * from cron.job;`

**Critical mobile settings:** `TTL: 14400` + `urgency: 'high'` (short TTL / default urgency = silent drops). Test sends use `last_tested_at` to avoid blocking scheduled sends. **iOS:** requires 16.4+, must install PWA to home screen (not Safari tab), subscriptions expire after ~2 weeks of non-use. EU iOS 17.4+ may block standalone PWA (DMA).

Any sync strategy changes must update this section and `Known Failures`.

---

## Authentication

All users must sign in via Supabase. Guest mode has been removed. RLS ensures user isolation.

## Settings and Personalization

**Learning Focus (0-3)** — `0` skip, `1` low, `2` medium, `3` high. Controls quiz task modality frequency, Study card reveal preference, and the weighted overall knowledge score.

**Syntax Frequency (0-3)** — same scale, mapping to 0%/20%/35%/50% of quiz questions being tile-ordering exercises. Degrades to all MCQ if vocab satisfies no template.

**Trivia Frequency (0-3)** — effectively an on/off switch: `0` disables trivia entirely, any other value enables it. How many cards actually appear is decided by ranking (see "Trivia Cards"), not by the setting, so the 1/2/3 interval scale in `TRIVIA_FREQUENCY_META` is vestigial.

**Other controls** — cards per session, character size, pinyin style, TTS voice/rate/auto-play, quiz difficulty (easy/hard/expert, which also seeds the default word selection + decay), **Which words** (weak / coverage / due review / random, overriding that default), PWA reminders (per-device local time + timezone, default 4:00 PM).

**Theme is locked to `duo`** for everyone: `THEME_PICKER_ENABLED = false` (`src/types/settings.ts`) hides the picker and `activeTheme()` (`settingsStore.ts`) pins what's applied. The other 7 themes and their CSS are untouched, and stored preferences are deliberately *not* rewritten, so flipping the flag back restores each user's old choice instead of stranding everyone on duo.

---

## UI and Interaction Design

**These are the defaults for all new UX, not opt-in extras.** Every new page, card, modal, or control is expected to follow every rule here. A surface that skips them feels foreign next to the rest of the app, so treat an exception as a deliberate decision worth stating. Primitives live in `src/index.css` and `src/services/hapticService.ts` — extend those rather than inventing per-page styles.

1. **Chunky buttons** — `btn btn-chunky` on tappable controls. A solid bottom edge compresses on `:active` so taps feel physical. Solid variants get a darker edge via `color-mix`, others derive it from `currentColor`, so it adapts to all 8 themes. Ghost variants get no edge (with no fill above it, an edge reads as a stray underline).
2. **Thumb-sized targets** — primary choices ≥72px tall (`.answer-option`), primary actions `btn-lg`. Size for thumbs, not cursors.
3. **Animate every entrance** — `pop-in` (new card), `slide-up` (feedback), `tile-pop` (tiles), `pulse-correct` / `shake` for right/wrong. Content should never just blink into existence.
4. **Haptics on every committed action** — `haptic('tap'|'select'|'correct'|'wrong'|'complete')`. Applies app-wide, not just Quiz: taps, selections, and any success/failure moment.
5. **Never move what the user is looking at** — see Layout Stability below. This is the rule most easily broken and the most jarring when broken.
6. **Semantic color** — `success` means correct, `error` means a mistake, `info` means neutral explanation. Never reuse error red for something that isn't wrong.

### Layout Stability (No Shift After Interaction)

Nothing may move when state changes — never yank content out from under a thumb. Learned in Quiz, where revealing an answer moved the first option row 113px:

- **Anchor containers to the top.** Never `justify-center` a container whose content grows; centering makes it expand upward as well as down.
- **Reserve space for anything that appears later.** Render it and toggle `invisible` (plus `aria-hidden`) instead of mounting it on demand.
- **Overlay decorations rather than inlining them.** The ✓/✗ on an answered option is `absolute` inside the button's padding, so it costs no height. Likewise keep border widths identical across states — a 2px→1px change on answer silently reflows the row.
- **Verify by measuring**, not eyeballing: compare `getBoundingClientRect().top` before and after. Note the automated browser tab freezes CSS animations at frame 0, so neutralize transforms first or you will chase phantom offsets from a frozen `scale()`.

### Constraints and Gotchas

- **`reduced-motion`** must disable both animations and haptics. Define animations in `index.css` so the global override catches them. **Haptics are Vibration API**, a silent no-op on iOS Safari — never let behavior depend on one firing.
- **A theme's `primary` must be clearly distinguishable from `error`**, since primary is the "Next" CTA sitting beside a red wrong answer. `sunset` was retired for failing this. Retiring a theme needs a `RETIRED_THEMES` entry (`settingsStore.ts`): stored settings still reference it, and an unknown `data-theme` silently falls back.
- **`duo` theme** = Duolingo's published palette (design.duolingo.com/identity/color): Feather Green `#58CC02`, Macaw `#1CB0F6`, Cardinal `#FF4B4B`, Bee `#FFC800`, Eel/Swan/Polar neutrals; streak badge uses Fox→Bee.
- Do **not** `@apply btn` inside a custom class — it inlines daisyUI's base background unlayered, which then beats `btn-success`/`btn-error`. Put `btn` in the markup.
- Do **not** set `disabled` on answered quiz options; daisyUI's disabled style greys out the fill and hides the correct/wrong feedback. Use `aria-disabled` + `pointer-events-none`.

### Saras (Mascot)

A seated veena player, the app's namesake: Saraswati (goddess of learning, always shown with a veena), *saras* (the water her name derives from), and सारस (the Sarus crane). Drawn as a musician **inspired by** that iconography — deliberately not the deity, so no extra arms or halo. `Saras.tsx` geometry, `useMascotRig.ts` motion, `QuizMascot.tsx` quiz behaviour, `mascotConfig.ts` knobs.

Four variability axes: **colour** (sari + veena wood) and **motion** (idle loop set) are seeded from the session id and fixed for the session; **action** and **emotion** come together from weighted reaction tables (`MASCOT_CONFIG.reactions`) rolled when an answer lands.

- She appears in **33% of sessions**, rolled once at session start — not per question, since colour is session-scoped and a per-question roll would flicker her in and out wearing different saris.
- Answer reactions wait **`reactionDelayMs`** (~420ms) after the tap so the gesture lands after you've registered the click, not in the same frame.
- Her band sits **below** the quiz, outside the scrolling area, so a card growing on answer scrolls in its own container and can never displace her (see Layout Stability). Sparse ambient gestures while the user reads, a bigger reaction on answer, then settle back to the accuracy baseline rather than to neutral.
- **Band height comes from the viewport and nothing else** (`viewportHeight - viewportReservePx`, capped at `maxStageHeightPx`): fixed before the first question and held for the whole session. Measured against the answered card (~463px): a 390×844 phone affords ~200px, a 375×667 phone nothing. Below `minStageHeightPx` she is **skipped entirely** rather than shrunk — on small phones that's what keeps the Next button above the fold. Viewport changes under `resizeThresholdPx` are ignored, since mobile URL-bar collapse otherwise makes her breathe.
- **Never size her against the card.** An earlier version measured the card via a `ResizeObserver` and shrank the band to the leftover space. Per question it was right; across a session it was wrong — cards differ in height (wrapped meanings, trivia, syntax tile grids), so she changed size as the quiz went along, and on tall syntax cards the leftover fell under `minStageHeightPx` and she vanished. A card taller than the remainder just **scrolls in its own container**; that's the trade for holding still.
- **Render her in every item branch** (MCQ, syntax, trivia) — scoping her to the MCQ branch made her disappear on every trivia and syntax item; she belongs to the session, not a question type.
- She is nudged left of centre and the navbar streak badge right by the same `horizontalOffsetPx`, since the badge floats above the centre of the navbar directly beneath her. Keep the two in sync.

---

## Tuning Constants (Hardcoded by Design)

Pacing and personality decisions, deliberately **not** user settings — exposing them would invite turning features into wallpaper or nuisance.

| What | Where |
| ---- | ----- |
| Mascot appearance rate, reaction tables + weights, idle/thinking timing, band sizing | `mascot/mascotConfig.ts` |
| Animation easings, follow-through lag, gesture keyframes | `mascot/useMascotRig.ts` |
| Haptic patterns | `services/hapticService.ts` |
| Themed review rate (`THEMED_REVIEW_CHANCE`) | `utils/reviewTheme.ts` |
| Trivia show fraction, earliest slot, stagger | `pages/QuizPage.tsx` |
| Knowledge update rates + decay floor; distractor weights | `utils/knowledge.ts`, `utils/quiz.ts` |
| Streak recovery window | `lib/streakGoal.ts` |

Everything else the user *can* change stays in Profile (cards/session, difficulty, focus, syntax + trivia frequency, theme, TTS, reminders).

---

## Themed Reviews

Occasionally a quiz session becomes a **themed review**: MCQ words come from one semantic cluster (Clock & Calendar, Question Words, At School…) with that theme's colour wash and a banner. Motivation is variable reward — most sessions look normal, so themed ones surprise.

- **Catalog**: `src/data/reviewThemes.ts` (24 themes). Curated hanzi lists, *not* a `category` filter — `category` was built for distractor selection, so its buckets are the wrong shape (`grammar` mixes particles/conjunctions/prepositions; At School cuts across place/person/object/communication). `validateReviewThemes()` catches typo'd hanzi, which would otherwise silently shrink a theme below viability.
- **Selection**: `src/utils/reviewTheme.ts`. Fires on `THEMED_REVIEW_CHANCE` (20%) of sessions, rolled per session; **always fires on localhost**. Override with `?reviewTheme=<id>` or `?reviewTheme=off`.
- **Viability gate**: needs `max(8, ceil(cardsPerSession * 0.8))` known words, computed per user per session and never precomputed — it depends entirely on which words the user has checked off. A theme surfacing 4 words is worse than no theme.
- **Scope is MCQ word selection only.** Distractors (via `generateQuizSession`'s `distractorPool` arg) and syntax exercises intentionally keep the full pool: narrow options repeat and become guessable, and a narrow pool satisfies no syntax template, silently degrading the session to all-MCQ. Unlike `todayFilterStore`, which narrows the whole session for Quiz *and* Study — the two filters have deliberately different scopes.
- **Visuals**: `.quiz-themed` / `.review-banner` in `index.css`, driven by a `--review-tint` custom property mixed over the current base colours. Never recolours primary/success/error — right vs wrong keeps its semantic colour.

---

## Trivia Cards

Between quiz questions, an LLM card explains something surprising about the word just answered — character reuse, literal composition, etymology — and offers **exactly one next word** to add to vocab in a tap.

- **Three card shapes, and the third is legitimate.** `missing_atom` (a character the user reads inside 2+ of their words but never learned alone), `buildable_compound` (a real word whose every character they own), and a plain `fact` with no suggestion. A suggestion used to be *mandatory* — that was the bug, not the feature: with no valid offer available the model manufactured one, producing a fact about one word and an unrelated word to add. `isShowableTrivia` now shows any card that generated cleanly.
- **The model is verified, not trusted** (`verifySuggestion` in `netlify/functions/trivia.ts`). `kind` is a self-reported string, so every claim is re-derived from the vocabulary: a `missing_atom` must be one of the candidates the app computed and sent, and every character of a `buildable_compound` must be an existing single-character entry. A failing suggestion is stripped and the card ships as a plain `fact`; the reason lands in `trivia_log.discard_reason`.
- **Atoms are computed, compounds are proposed.** `findMissingAtoms` derives atom candidates entirely from the user's words, so no model guess is involved — 29 exist at 479 known words. Compounds can't work that way: nothing in the data says 超人 is a real word while 超书 isn't, so the model proposes and the character check rejects.
- **Count stems, not words.** 期 looks like it hides in 10 words, but nine are 星期一, 星期二, 星期三 … — one stem in ten costumes, which makes a padded card. A compound containing a shorter known compound isn't independent evidence (`stemCompounds`).
- **A suggested gloss must not restate an existing one.** Meanings are quiz prompts: two cards with indistinguishable English make both unanswerable (the 些/少 failure, both stuck near 52% against an 89% baseline). Glosses are checked for sense collisions against known entries, plus the hanzi/pinyin/jargon rules from "Writing a Gloss"; a colliding gloss gets one rewrite pass to distinguish it before the suggestion is dropped.
- **Generate many, show few.** A fact is generated for every eligible question in the background, then `rankTrivia` picks the keepers. Quality is only knowable after generation, so curating beats showing whatever landed at a fixed interval. Tune `TRIVIA_SHOW_FRACTION`, not a user setting. **`TRIVIA_DEBUG_SHOW_ALL` must stay `false` on main**: the ranking effect returns early on it, so leaving it `true` shows every generated card and makes `TRIVIA_SHOW_FRACTION` and every later curation change inert (see `Known Failures`).
- **Back half only** (`TRIVIA_EARLIEST_FRACTION` 0.5). A call takes seconds; an early slot would be reached mid-spinner. Starting halfway in guarantees cards are ready on arrival and halves the calls per quiz. Slots are staggered, one per word, never last (that would only delay the results screen).
- **Failures are soft.** A dead LLM call renders an in-card error with retry and never blocks the quiz.
- **Character status is computed client-side** (`src/lib/characterIndex.ts`), not by the model — it kept marking words the user had just been quizzed on as "new". `entry` (own vocab row) beats `seen` (inside a known compound).
- The card's known-word context is capped at 120 words, biased toward words sharing a character with the focus word. **The verification payload is not capped, and not narrowed either** — the quiz pool is filtered by `paused` *and* the "for today" filter, so `fetchTrivia` scopes the three checks separately: atoms/owned characters from every unpaused word (derived from a chapter-filtered pool, they offer as "missing" a character the user owns in an excluded chapter), and the duplicate check against *every* row including paused ones. An unchecked word is still a word the user has, and offering it renders a card whose only state is a non-actionable "In vocab".
- **Accepting a suggestion for a word already in vocab enrols it** rather than inserting a duplicate row: `handleAddSuggestedWord` un-pauses the existing concept. `isKnownWord` therefore counts only unpaused words, so a paused suggestion still shows an Add button.
- **Every card is logged** to `trivia_log` (`src/lib/triviaLog.ts`), at *generation* time rather than display time: most cards are never shown, so judging quality from the survivors samples the wrong population. `shown` and `word_added` are patched on afterwards, making generated → shown → accepted measurable. Words are stored as text with no FK to `vocabulary`, so a vocab edit can never erase history. Logging failures are swallowed — analytics must never disturb a quiz — but a Postgres `42P01` is called out by name once per load, since "table never created" and "feature never ran" otherwise look identical from an empty table. **`20260918094500_create_trivia_log.sql` has never been confirmed applied to production**; until someone checks, assume the table may not exist there.

## Chat History (Not Shipped)

Supabase-backed chat history — a conversation drawer, reopenable threads, tool calls surviving reloads — is **built but deliberately excluded from main**. Its migration `20260729140000_create_chat_conversations.sql` (`chat_conversations` + `chat_messages`, RLS per user) was never applied to production, and shipping the client without the tables would have silently dropped every thread on refresh while burning an LLM call per turn on titles that could not be saved. The SQL is kept in the repo, unapplied and ready.

**To enable**: apply the migration, verify the two tables exist, then restore `src/pages/ChatPage.tsx`, `src/components/ChatHistoryDrawer.tsx`, and `src/lib/chatHistoryService.ts` from branch `feature/duolingo-ui-refresh` (commit `a410fbb`) and pass `userId` to `ChatPage` in `App.tsx`. `netlify/functions/chat.ts` already carries the title-generation branch the drawer needs, so no server change is required. Until then Chat keeps its rolling localStorage thread (`langseed_chat_history`, 50 messages).

## LLM Provider

`netlify/functions/_model.ts` resolves the model for both chat and trivia. **OpenRouter is preferred when `OPENROUTER_API_KEY` is set** (one key covers every provider, so switching models is an env change), falling back to Anthropic direct via `ANTHROPIC_API_KEY` so existing deployments keep working. Override slugs per role with `TRIVIA_MODEL` / `CHAT_MODEL`; both default to Claude Sonnet 4.6, so switching providers changes the route and not the behaviour.

Both functions verify the caller's Supabase access token before spending a model call.

## Syntax (Integrated into Quiz)

Syntax exercises are now mixed into each quiz session (no separate tab). Controlled by `syntax.frequency` setting (0-3: Skip/Low/Med/High) — maps to 0%/20%/35%/50% of quiz questions being syntax. Falls back to all MCQ if the user's known vocab doesn't satisfy any template.

Template-driven grammar/word-order practice using known vocabulary (~130 templates). Covers HSK1 chapters 3–15 grammar at three levels (L1: basic SVO/是/有/很/不/请/的; L2: questions, negation, modals, adverbs, progressive, completion; L3: time expressions, past tense, 是...的 emphasis). See `src/utils/syntax.ts` for full grammar catalog.

**Exercise format**: tile reordering (no distractors). EN→CN shows English prompt, user arranges Chinese tiles. CN→EN shows Chinese, English tiles are lowercase-shuffled to prevent capitalization-based guessing. Verb conjugation auto-adjusts for subject person.

**Slot filling**: words fill template slots via `SEMANTIC_CATEGORIES` + `VOCAB_CATEGORY_TO_SYNTAX`. Only known/unpaused words participate. Verbs, particles, numbers appear only as `fixedWords`. See `src/types/syntax.ts`.

**Slot-filter rules (`src/utils/syntax.ts`)**

- `SEMANTIC_CATEGORIES[word]` is **authoritative**. An explicit entry (including `[]`) wins over `VOCAB_CATEGORY_TO_SYNTAX[word.category]`. Use `[]` to block a word from all slots (verbs, interrogatives, single-character morpheme roots like `师/员/者/口/体/儿/室/馆/国/店`, bare directionals `里/外/上/下/前/后`, and HSK1 V-O compounds `吃饭/睡觉/看见` — they remain in vocab quizzes but never appear as sentence subjects/objects).
- `isSlotEligible(word)` rejects `paused`, `source==='compound'`, and `part_of_speech==='phrase'` words so user-added compound study items (`喝水`, `回家`, `几点回家`) never slot in.
- `allFixedWordsKnown(...)` requires every `fixedWord` (verb/particle/negator the template renders verbatim) to also be in the user's known vocab. Without this, zero-slot templates like `how_to_write` (fixedWords `这个/字/怎么/写`) "unlocked" for users who hadn't accepted any of those words — they'd see the same surprise sentence on every refresh. Now the template only counts as available if the user has actually approved every word that will appear.
- English conjugation is data-driven via `THIRD_PERSON_TO_BASE`. Module load runs `validateEnglishPatterns()`; any new template using an unregistered `-s` verb form prints a `console.warn` (e.g. adding "speaks" or "writes" without registering it).
- `您` (formal you) is treated as second-person for English conjugation, alongside `你`.
- Possessive templates (`possessive_book`, `possessive_food`) require `posFilter: ['pronoun']` on the subject, so we never produce "Mr.'s books".
- **Narrow tags beat broad ones.** `edible` was doing too much work, so verb-specific subsets exist: `cookable` (objects of 做 — dishes and meals, never raw fruit: "会做水果" ✗), `listenable` (objects of 听 — was reusing `watchable`, giving "听电影" ✗), and `study_place` (destinations for the 去…看书/看电影 errand templates — any destination gave "去车站看电视" ✗). Venue words whose DB rows are categorised `food` (`餐厅`, `饭馆`) carry explicit `['place','destination']` overrides; without them they derived `edible` and became objects of 吃/做 ("学生吃餐厅吗" ✗).
- `TemplateSlot.excludeCategories` disqualifies a word that otherwise matched, for strict-subset exclusions the positive tags can't express: the like/love templates accept any `edible` **except** `bare_meal` (`饭`), because 吃饭/做饭 are idiomatic but 喜欢饭/爱饭 are not.
- `ADJECTIVE_SUBJECT_CATEGORIES` + `fillIsCoherent()` enforce **cross-slot** agreement, which unary tags cannot: 好吃 and 高兴 are interchangeable as far as the adjective slot is concerned, but only food is delicious and only an animate subject is happy ("小姐很好吃" ✗). Adjectives absent from the map are unrestricted. Because an early slot pick can now strand a later slot, `canFillTemplate` backtracks instead of taking the first match — greedy matching would wrongly report a template as locked.
- English predicate nouns are number/article-aware: `identityGloss()` renders the 是 templates as "is a teacher" / "are teachers" (was "is the teacher"), and `SENTENCE_ENGLISH` subject forms are singular for countables so the copula agrees ("Books is under the table" → "The book is under the table"). The `item` role uses the subject form since it heads its clause in every template that uses it.

**Local syntax review tooling (gitignored: `.local-review/`, `.cache/`)**: `enumerate-sentences.ts` pulls each user's known vocab from Supabase and writes every possible sentence per template; `classify-findings.ts` buckets the output by issue pattern. Drives grammar-rule fixes. Output contains real user vocab — never commit it.

---

## Script Behavior (Update When Scripts Change)

### NPM Scripts

`npm run dev` (Vite dev server), `build` (TypeScript + production bundle), `lint` (ESLint), `preview` (preview built app). Note `lint` has a pre-existing backlog of errors in untouched files; `build` is the gate.

### Content/Vocabulary Data

`src/data/hsk1_vocabulary.json` — canonical word list (354 entries). This is the **primary data source** the app reads from (see "Vocabulary Data Flow" above). Ch 1-15: standard HSK1 textbook. Ch 16: advanced function words (particles, prepositions, conjunctions, common verbs, noun morphemes). Negative chapters: supplementary entries tied to their positive chapter — mostly compound phrases (`zài duìmiàn`, `mǎi dōngxi`), but also five single characters added alongside a chapter's theme (`wài`/`zuǒ`/`yòu` at −10, `ǎi`/`gāo` at −16). The Vocabulary page labels every negative chapter "Compound phrase" and hides them behind the Phrases toggle, so those five are mislabelled and hidden; the sign is intentional, not a data error.

**TTS polyphonic characters**: Browser SpeechSynthesis mispronounces polyphonic characters (多音字) like 了/的/地/得/着. Pre-recorded audio clips (`public/audio/tts/`) are used instead, generated via macOS `say -v Tingting` + ffmpeg. See `STATIC_AUDIO` map in `src/services/ttsService.ts`.

Extraction scripts under `content/hsk1/`: OCR + extraction utilities for textbook-driven vocab imports.

#### Second textbook: Developing Chinese — Elementary Speaking Course 1

`content/developingchinese/developing_chinese_vocabulary.json` — 440 New Words entries across the book's 23 Units, `source: "developing_chinese_1"`, `chapter` = Unit number. Same schema as the HSK1 file (word, pinyin, part_of_speech, meaning, chapter, source, category), so it imports into the Supabase `vocabulary` table unchanged. 143 distinct words (156 entries) overlap the HSK1 list; those reuse HSK1's `category` so the two sources agree. **Not** imported at runtime — Supabase is still the source of truth.

Why this pipeline differs from HSK1's: the book is a scan with no text layer, and its vocabulary tables are four-column with tone-marked pinyin. macOS Vision OCR reads the columns out of order and drops tone marks entirely (mā/má/mǎ/mà all come back as `md`), which is useless for a speaking course. So OCR is used only to locate pages cheaply, and a vision model does the actual reading:

1. `ocr_extract.py` — renders every page and OCRs it with macOS Vision into `ocr/page_NNN.txt` (~276 pages, minutes, free).
2. `extract_vocabulary.py --find` — maps Units to page ranges from the PDF outline and greps the OCR text for the New Words banner (plus the following page, since lists run over).
3. `extract_vocabulary.py` — re-reads each candidate page with a vision model (OpenRouter, `OPENROUTER_API_KEY` from `.env`) and gets structured JSON back. Each page is read twice and the results unioned: the vision pass is not repeatable even at temperature 0, and consecutive runs differed by ~2% of entries.
4. `extract_vocabulary.py --recheck` — every entry whose pinyin disagrees with `pypinyin` gets re-read at 320 dpi. Most disagreements are legitimate book conventions (neutral tone `xièxie`, erhua `nǎr`, capitalised proper nouns); the pass exists to catch the real misreads (`māmahūhū` → `mǎmahūhū`). Two the model got wrong twice are pinned in `MANUAL_PINYIN`.
5. `extract_vocabulary.py --categorize` — fills `category`, reusing HSK1's label wherever the word already exists there.

Environment: `python3.12 -m venv .venv-extract && .venv-extract/bin/pip install pymupdf pyobjc-framework-Vision pyobjc-framework-Quartz requests pypinyin` (gitignored; the OCR step is macOS-only).

### ML/Analysis Scripts

`analysis/quiz_ml_model.py` — offline model predicting quiz correctness from context features. Not runtime. Data in `analysis/quiz_attempts_data.json` (gitignored). Export via MCP Supabase read or Python client (see script docstring). **v2 (Apr 2026):** 26 features (was 11), including `knowledge_before`, modality pair one-hot encoding, individual user averages, per-concept attempt number. Models: Logistic Regression, Random Forest, HistGradientBoostingClassifier + isotonic calibration. Evaluation via stratified 5-fold CV. Best calibration: Brier 0.066 (HGB+Cal). Best discrimination: ROC-AUC 0.844 (LR). Log feature/label changes here.

---

## Database and Migration Safety (Critical)

Historical incident (Feb 2, 2026): a migration changed ID references and added a FK path that orphaned/deleted large quiz history. Never repeat this class of failure. `.cursorrules` holds the binding rules; the essentials:

**Never** add FK constraints against remapped IDs without a mapping table, put `ON DELETE CASCADE` on a user-history path without full impact analysis, or recreate a live user table. **Always** back up prod first, show the exact SQL, explain the blast radius, wait for explicit approval, and test on a production-like copy or branch.

**Sensitive tables**: `quiz_attempts` (history + analytics + ML inputs), `user_progress` (current learning state), `user_settings` (behavioral preferences), `push_subscriptions` (per-device VAPID keys + reminder schedule), `chat_messages` (conversation content).

## Known Failures and Risk Areas

1. **Past migration data loss** on quiz history (see DB safety section above).
2. **Class imbalance in ML data** — mostly correct answers can overestimate model performance.
3. **Unsynced local progress risk** — cloud load can overwrite stale local state after interrupted sync.
4. **PWA migration not applied (Mar 2026)** — committed but never run against production. **Lesson**: verify migrations hit the live DB.
5. **PWA cron trigger missing (Mar 2026)** — Edge Function existed but no pg_cron job called it. **Lesson**: wire up invocation, not just deploy.
6. **PWA push dropped on mobile (Mar 2026)** — short TTL + default urgency = silent drops in Doze. **Lesson**: use `TTL: 14400` + `urgency: 'high'`.
7. **Streak showed 0 (Apr 2026)** — Supabase `max_rows` silently truncated `.limit(10000)`. **Lesson**: always paginate with `.range()` for >1000 rows.
8. **Chat history held back (Jul 2026)** — built, then deliberately not shipped because its migration wasn't applied. See "Chat History (Not Shipped)". **Lesson**: verify a table exists in prod *before* the code that reads it is ready to merge, not after.
9. **Trivia curation never ran (Sep 2026)** — `TRIVIA_DEBUG_SHOW_ALL` shipped `true` in the feature's first commit and stayed true, and the ranking effect returns early on it. Every generated card was shown, `rankTrivia` never ran in production, and each later "improve the recommendations" commit landed on code a debug flag had already switched off. **Lesson**: a debug override that skips a whole code path must default to off on `main`; a flag left on makes every subsequent fix to that path unobservable.
10. **Accepted trivia words orphaned (Sep 2026)** — `addCustomWord` inserted the `vocabulary` row and left `user_progress` to the debounced sync. `loadFromCloud` replaces the local cache wholesale from `user_progress`, so a word added and not synced before the next app open disappeared from every surface while staying in the catalog. Now enrolled at add time. **Lesson**: a `vocabulary` row without `user_progress` is invisible — write both in the same action, never across a sync boundary.
9. **Streak recovery paid the wrong gap (Sep 2026)** — extras were spent newest-gap-first, so older gaps expired out of `RECOVERY_WINDOW` and permanently severed the run behind them; users lost restorable streak length with no warning. **Lesson**: when credits expire, spend them earliest-deadline-first.
11. **One account's progress written over another's (Oct 2026)** — the localStorage cache was shared by every account on a device and `App.tsx` loaded from the cloud once per page load, so signing into a second account without a reload kept the first account's words in memory and the next sync upserted them under the new user id (333 of one user's rows became copies of another's). The cache now records its owner (`langseed_cache_owner`), `loadFromCloud` drops a foreign cache and runs on every user-id change, and `syncToCloud` refuses to upload unless the in-memory words were loaded for that user. **Lesson**: any per-user data cached client-side must carry the user id, and the upload path must check it.

---

## Setup and Local Development

```bash
git clone https://github.com/avijit-thawani/mandarin.git && cd mandarin
npm install && cp .env.example .env && npm run dev
```

Required env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Optional: `VITE_DEV_USER_EMAIL`, `VITE_DEV_USER_PASSWORD` (dev auto-login), `VITE_VAPID_PUBLIC_KEY` (PWA reminders). Server-side (Netlify): `OPENROUTER_API_KEY` or `ANTHROPIC_API_KEY` for Chat and Trivia.

**Testing functions locally**: run `netlify functions:serve` (port 9999) alongside `npm run dev`; Vite proxies `/.netlify/functions` to it (`vite.config.ts`). This keeps you on port 5173, so the Supabase session and cached vocab still apply — going through `netlify dev` on 8888 is a different origin and loses both. The proxy is harmless when nothing is listening on 9999.

---

## Supabase Schema Overview (Conceptual)

Core tables: `vocabulary`, `user_progress`, `quiz_attempts`, `user_settings`, `push_subscriptions`, `daily_goals`, `quiz_sessions`, `trivia_log`.

`daily_goals` (`user_id`, `date`, `goal`, `updated_at`; PK `(user_id, date)`) stores the per-day streak goal recorded going forward on session completion. RLS restricts rows to the owning user. Days without a stored goal fall back to inference (see `src/lib/streakGoal.ts`).

`trivia_log` (`id`, `user_id`, `created_at`, `card_type`, `focus_word`, `title`, `body`, `suggested_word`, `suggested_pinyin`, `suggested_meaning`, `suggestion_reason`, `shown`, `discard_reason`, `word_added`, `model`, `session_id`) records every generated trivia card for quality analysis. RLS per user. **Words are text, not `vocabulary_id`, deliberately** — no FK means a vocabulary edit can never orphan or cascade away this history.

`quiz_sessions` (`id`, `user_id`, `created_at`, `goal`) is an append-only log, one row per completed session. Streaks count these directly (skip-proof) rather than inferring via `round(attempts/goal)`, which undercounts when questions are skipped. Days without session rows fall back to the attempts-based estimate.
RLS expectation: user tables are private; vocabulary is shared reference data.
If schema contracts change, update `src/types/database.ts`, sync services, and README together.

---

## Quick Task Routing Cheat Sheet

- "Quiz options are wrong" / "scores feel off" -> `src/utils/quiz.ts`, `src/pages/QuizPage.tsx`, `src/utils/knowledge.ts`
- "Sync conflicts" / "attempt logs missing" -> `src/lib/syncService.ts`, `src/lib/quizService.ts`, quiz transition logic
- "Pinyin chart or pronunciation" -> `src/pages/PinyinPage.tsx`, `src/data/pinyinChart.ts`
- "TTS mispronounces a word" -> `src/services/ttsService.ts` (known polyphonic limitation, no fix yet)
- "Syntax generation bugs" -> `src/utils/syntax.ts`, `src/types/syntax.ts`, `src/components/SyntaxExerciseCard.tsx`
- "Themed review never appears / wrong words" -> `src/utils/reviewTheme.ts`, `src/data/reviewThemes.ts`
- "Trivia cards missing / wrong facts" -> `src/pages/QuizPage.tsx`, `src/lib/triviaService.ts`, `netlify/functions/trivia.ts`
- "LLM calls failing" -> `netlify/functions/_model.ts`, Netlify env vars; "chat history missing" -> expected, see "Chat History (Not Shipped)"
- "Push notifications broken" -> `src/lib/pwaReminderService.ts`, `supabase/migrations/`, `supabase/functions/send-reminders/`
- "Streak/recovery issues" -> `src/hooks/useStreak.ts`, `src/pages/ProfilePage.tsx`, `src/components/Navbar.tsx`
- "Buttons/animations/haptics wrong" -> `src/index.css`, `src/services/hapticService.ts`; "vocab import issues" -> `content/hsk1/*.py`, vocabulary store ingest path

---

## License

Private use.