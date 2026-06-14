# Progress: phase-2-supabase-backend-auth

**Phase file:** plans/phase-2-supabase-backend-auth.md
**Started:** 2026-06-14
**Mode:** sequential (SP1 irreversible; SP2→SP1, SP3→SP1, SP4→SP1+SP3)

## Sub-phase progress
- [x] 1: Schema migrations — COMPLETED. DoD **PASS** (verified live on a standalone postgres:15:
      migration applies cleanly; project + 4 scenes + 4 frames + 4 clips insert for clip_count=4;
      `source_frame_index != clip_index` rejected by `clips_source_frame_index_matches_clip_index`
      CHECK). Files: supabase/migrations/0001_init.sql, types/database.ts. NOT committed (phase-end commit).
- [x] 2: RLS policies + storage buckets — COMPLETED. DoD **PASS** (verified live on local stack: owner sees
      rows / non-owner 0 / forged insert blocked; 4 private buckets; signed URL upload+fetch OK). File:
      supabase/migrations/0002_rls_storage.sql. Helper `public.is_project_owner(uuid)`; storage path contract
      `<project_id>/<filename>`. NOT committed (phase-end). NOTE: Storage REST needs JWT-format keys from
      `supabase status -o env`, not the `sb_secret_/sb_publishable_` formats.
- [x] 3: Auth (magic-link) + gated session — COMPLETED. DoD **PASS** (live: signed-out /studio → 307
      /login; real Mailpit magic link → session cookie → /studio 200; tsc+biome clean). Files:
      lib/supabase/client.ts, lib/supabase/server.ts, app/login/page.tsx, app/auth/callback/route.ts,
      middleware.ts (+ @supabase/ssr install). NOT committed (phase-end).
- [x] 4: Typed data-access layer + pipeline-math — COMPLETED. DoD **PASS** (npm test 12/12; tsc clean;
      live create→read→delete project smoke against local DB). Files: lib/data/{projects,messages,scenes,
      frames,clips,references,reels}.ts, lib/pipeline-math.ts, lib/pipeline-math.test.ts (+ vitest).

## Phase-level checks
- DoD: **PASS** — schema migrated + RLS on (SP1/SP2 live), 4 private buckets (SP2), /studio auth-gated (SP3 live),
  pipeline-math tests green & fail-on-broken-1:1:1 (SP4). npm test 12/12, tsc clean, biome clean.
- Slop scan: **PASS** — no secrets/TODO/FIXME/console.log/`any` in the diff.
- CSO: **PASS** — no secrets in code; service-role key absent from client/components; auth gate verified live;
  data-access via parameterized supabase-js; deps (@supabase/ssr, @supabase/supabase-js, vitest) reputable/current.
- STATUS: COMPLETE
- Local-dev note: supabase/config.toml `[analytics] enabled = false` (Colima docker-socket mount workaround).

## Environment notes
- Docker via **colima** is up. `supabase start` aborts on colima: `vector` (fixed by disabling analytics)
  then `storage` container reports unhealthy → whole stack stops. Standalone postgres:15 works (used to
  validate SP1).
- `.env.local` `DATABASE_URL` password is **stale** (28P01 auth failed) — refresh from the Supabase
  dashboard for cloud validation/`supabase db push`.
- config.toml: `[analytics] enabled = false` (local-dev workaround; not committed yet — orchestrator decides).
