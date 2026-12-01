# Saras

A web app for learning Mandarin: adaptive quizzes on the words you choose, tracked separately for characters, pinyin, meaning and audio. Live at [mandarin.thawani.co](https://mandarin.thawani.co) (sign-in is invite-only; open an issue to ask).

<div align="center">
  <video src="https://github.com/user-attachments/assets/81fdfc7a-4867-4567-be19-0616e39188aa" controls width="360"></video>
</div>
<p align="center"><sub>60-second demo, with sound (<a href="docs/media/saras-demo.mp4">MP4 file</a>) · street footage: AmbienceX, CC BY 3.0, via Wikimedia Commons</sub></p>

## What it does

- **Vocabulary** — browse HSK1 words by chapter and part of speech, and tick the ones you want to learn. Only ticked words are ever quizzed, so the pool grows at your pace.
- **Quiz** — multiple choice across all 12 directions between character, pinyin, meaning and audio, with distractors chosen to be plausible. Aims to keep you around 70-80% correct.
- **Syntax** — sentence-building exercises mixed into the quiz, generated from ~130 grammar templates using only words you know.
- **Trivia** — occasional LLM cards about the word you just answered (how its characters are reused, what it literally means), each checked against your vocabulary before it is shown.
- **Pinyin** — listening and speaking practice on your known words.
- **Chat** — an LLM tutor that can add words to your vocabulary.
- **Study** and **Profile** — self-paced flashcards, progress charts, streaks, settings.

It installs as a PWA, works offline, syncs across devices, and can send a daily reminder.

## Stack

React 19, TypeScript, Vite, Tailwind + daisyUI. Supabase for auth, Postgres and push-reminder scheduling. Netlify for hosting and the two LLM functions (Vercel AI SDK, via OpenRouter or Anthropic).

## Run it yourself

```bash
git clone https://github.com/avijit-thawani/mandarin.git && cd mandarin
npm install && cp .env.example .env && npm run dev
```

You need your own Supabase project: set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env`. Self-hosting takes some setup: `supabase/migrations/` covers only the later tables, and the four core ones (`vocabulary`, `user_progress`, `quiz_attempts`, `user_settings`) have to be created from the types in `src/types/database.ts`. Chat and Trivia also need `OPENROUTER_API_KEY` or `ANTHROPIC_API_KEY` set for the Netlify functions; the rest of the app works without them. `.env.example` lists the optional variables.

`npm run build` type-checks and builds; it is the check to run before pushing.

## Where things are

| Path | What |
| ---- | ---- |
| `src/pages/` | One file per tab |
| `src/utils/` | Quiz selection, knowledge scoring, sentence generation |
| `src/lib/` | Supabase sync, streaks, trivia client |
| `netlify/functions/` | Chat and trivia LLM endpoints |
| `supabase/` | Migrations and the reminder Edge Function |
| `content/`, `analysis/` | Offline scripts: textbook vocabulary extraction, quiz-data modelling |

[`AGENTS.md`](AGENTS.md) is the detailed guide: data model, quiz and sync behaviour, UI rules, database safety, and the list of past failures and what they taught.

## License

No license has been chosen yet. The source is public to read.
