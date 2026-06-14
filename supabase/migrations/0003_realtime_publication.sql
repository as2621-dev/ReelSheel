-- Migration 0003 — Realtime publication for the pipeline tables (ReelSheel M1, Phase 4 SP4).
--
-- Scope: add `frames`, `clips`, and `reels` to the `supabase_realtime` publication so the
-- Studio's `useProjectPipeline` hook receives live INSERT/UPDATE/DELETE pushes per
-- `project_id` (reference/integrations.md "Realtime: enable on frames, clips, reels";
-- reference/api-contracts.md "Realtime"). Without this, the hook's subscription receives no
-- row events and the columns/editor only reflect the initial fetch (no live updates).
--
-- Migrations 0001/0002 created the tables + RLS but never added them to the publication, which
-- ships empty by default — this closes that gap. RLS still governs WHICH rows a subscriber sees
-- (Realtime respects read policies), so adding the tables here does not widen access.
--
-- DELETE events only carry the row's replica-identity columns in `payload.old`. The default
-- replica identity (primary key) is sufficient for the hook, which keys deletes by
-- `frame_id` / `clip_id` (the PKs) — so no `REPLICA IDENTITY FULL` is required.

alter publication supabase_realtime add table frames;
alter publication supabase_realtime add table clips;
alter publication supabase_realtime add table reels;
