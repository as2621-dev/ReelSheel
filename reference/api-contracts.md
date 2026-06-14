# Reference — API Contracts & Data Model

**Why this exists:** every phase reads/writes the same pipeline entities. These TypeScript types are the
contract between the Next.js client, Supabase rows, and Trigger.dev tasks. Keep DB columns and TS types in
lockstep (verbose, intention-revealing names per CLAUDE.md).

**Architecture:** the **4-keyframe pipeline** (see `reference/pipeline-skills/pipeline-workflow-spec.md`).
A reel of `N` clips owns **`N` scenes → `N` keyframes (frames) → `N` clips**, mapped **1:1:1** by index
`1..N`. Each clip is animated **image-to-video** from its single keyframe (Seedance 2.0). There is **no
shared seam** — `clip[i]` references exactly one source frame. (A soft transition via `end_frame_index` is
an optional, off-by-default enhancement, not the core model.)

**When to update:** whenever a new pipeline stage adds state, or a status transition changes.

## Conventions
- snake_case in Postgres columns; camelCase in TS (map at the data-access layer).
- IDs are `uuid`. Timestamps are `timestamptz`, suffixed `_at`.
- Every generated artifact row carries a `status` enum and (where applicable) a provider job id and a
  Storage `*_path`. Frames are produced by one **Gemini Batch** job (`gemini_batch_name` on the project);
  clips are produced per-clip on **fal** (`fal_request_id`).
- **Deterministic slot index** drives every filename: `kf_0N` (frame) → `clip_0N` (clip) → position `N` in
  the reel. Centralize the arithmetic in `lib/pipeline-math.ts`; never inline it.

## Status enum (shared by frames, clips, reels)
```ts
type PipelineStatus = 'blank' | 'queued' | 'rendering' | 'done' | 'failed';
// blank     = not started (empty slot)
// queued    = enqueued to Trigger/Gemini-batch/fal, awaiting a worker
// rendering = Gemini/fal/Remotion actively producing
// done      = artifact stored, path populated
// failed    = see error_message; user can retry (redo)
```

## Locked pipeline defaults (project-level, overridable per slot)
```ts
interface PipelineDefaults {
  aspect_ratio: '9:16';            // all images and video — never crop later
  image_resolution: '2K';         // Nano Banana Pro keyframes (1K draft / 4K only for print)
  video_resolution: '480p';       // Seedance default tier; bump a single soft clip to 720p
  video_duration_seconds: 15;     // per clip
  video_tier: 'fast' | 'standard'; // default 'fast'
  generate_audio: boolean;        // default false (music is overlaid in Remotion, Stage 3)
}
```

## Entities

```ts
interface Project {
  project_id: string;
  owner_user_id: string;          // single-user MVP, but scoped from day one
  project_name: string;           // shown in the projects rail
  reel_length_seconds: number;    // 10..60  (default 60)
  clip_count: number;             // 2..6    → implies clip_count frames (1:1)
  defaults: PipelineDefaults;     // locked defaults above (stored as columns or jsonb)
  audio_track_path: string | null; // optional music track (Supabase Storage), overlaid at stitch
  gemini_batch_name: string | null; // the Stage-1 Gemini Batch job name (persist to resume polling)
  cost_images_usd: number;        // accumulators (Stage 1)
  cost_clips_usd: number;         // Stage 2
  cost_render_usd: number;        // Stage 3
  created_at: string;
  updated_at: string;
}

interface ConversationMessage {
  message_id: string;
  project_id: string;
  role: 'user' | 'assistant';
  body: string;                   // plain text; no status bars in the chat
  created_at: string;
}

interface Scene {
  scene_id: string;
  project_id: string;
  scene_index: number;            // 1..clip_count  (one scene per clip/slot)
  scene_title: string;            // e.g. "Cold open"
  scene_description: string;      // the brief the AI wrote / user edited
  scene_span_label: string;       // e.g. "0–15s" (display only)
  created_at: string;
}

interface Frame {
  frame_id: string;
  project_id: string;
  frame_index: number;            // 1..clip_count  (N keyframes, 1:1 with scenes)
  batch_key: string;              // deterministic slot key, e.g. "kf_01" (maps batch output → slot)
  image_prompt: string;          // Nano Banana Pro prompt — AI-authored, user-editable
  reference_ids: string[];        // ReferenceAsset ids attached to THIS frame's prompt (with roles)
  status: PipelineStatus;
  image_path: string | null;      // Supabase Storage path once done (2K, 9:16 PNG)
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface Clip {
  clip_id: string;
  project_id: string;
  clip_index: number;             // 1..clip_count
  source_frame_index: number;     // = clip_index  (the single keyframe this clip animates)
  end_frame_index: number | null; // optional: a later frame for a start→end transition (default null)
  video_prompt: string;           // Seedance 6-part prompt — AI-authored, user-editable
  motion: string;                 // short "what moves + camera" note (input to the prompt)
  duration_seconds: number;       // default 15 (or reel_length_seconds / clip_count); editable
  trim_in_seconds: number;        // editor in-point (default 0)
  trim_out_seconds: number;       // editor out-point (default duration_seconds)
  audio_ref: string | null;       // optional per-clip audio ref → routes to reference-to-video
  keeper: boolean;                // mark to re-render at a higher tier/res without touching others
  attempts: number;               // retry counter (cap in code; record failure on the slot)
  status: PipelineStatus;
  video_path: string | null;      // 480p 9:16 MP4 once done
  fal_request_id: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface ReferenceAsset {
  reference_id: string;
  project_id: string;
  // Nano Banana Pro role assignment — the model holds identity for up to 5 people / 14 refs and
  // does NOT guess each ref's purpose; we bind it explicitly when authoring the image prompt.
  reference_kind: 'face' | 'pose' | 'style' | 'product' | 'background' | 'composition';
  asset_name: string;             // e.g. "barista_face.jpg"
  image_path: string;             // Supabase Storage path
  created_at: string;
}

interface Reel {
  reel_id: string;
  project_id: string;
  status: PipelineStatus;         // stitch render state
  video_path: string | null;     // final ≤60s MP4 (1080×1920)
  music_track_path: string | null; // optional, overlaid in Remotion
  captions: Record<'youtube' | 'tiktok' | 'instagram', string> | null;
  created_at: string;
  updated_at: string;
}
```

## Invariants (enforce in code — CLAUDE.md Rule 5, deterministic; live in `lib/pipeline-math.ts`)
- `scenes.length === clip_count`; `frames.length === clip_count`; `clips.length === clip_count` (**1:1:1**).
- `frame[i].frame_index === i`, `scene[i].scene_index === i`, `clip[i].clip_index === i` for `i` in `1..N`.
- `clip[i].source_frame_index === i` (each clip animates its own keyframe).
- `end_frame_index`, when set, is a **different** valid frame index `1..N` (optional transition only).
- `frame[i].batch_key === "kf_0" + i` and `clip[i].source_frame_index === i` — the slot index is the single
  source of order (`kf_0i → clip_0i → position i`).
- `sum(trim_out - trim_in) <= reel_length_seconds` and the stitched reel must be `<= 60s`.

## Error response shape (API routes)
```ts
interface ErrorResponse {
  error_code: string;             // machine-readable, snake_case
  error_message: string;          // human-readable
  error_details?: Record<string, unknown>;
  fix_suggestion?: string;        // per CLAUDE.md logging guidance
  timestamp_utc: string;
}
```

## Realtime
The client subscribes to `frames`, `clips`, and `reels` rows for the active `project_id`. Trigger tasks
update `status` / `*_path`; Supabase Realtime pushes the row change; the UI flips blank→spinner→image with
no polling. (Design decision #2 in the master plan.)
