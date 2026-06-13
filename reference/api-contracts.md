# Reference — API Contracts & Data Model

**Why this exists:** every phase reads/writes the same pipeline entities. These TypeScript types are the
contract between the Next.js client, Supabase rows, and Trigger.dev tasks. Keep DB columns and TS types in
lockstep (verbose, intention-revealing names per CLAUDE.md).

**When to update:** whenever a new pipeline stage adds state, or a status transition changes.

## Conventions
- snake_case in Postgres columns; camelCase in TS (map at the data-access layer).
- IDs are `uuid`. Timestamps are `timestamptz`, suffixed `_at`.
- Every generated artifact row carries a `status` enum and (where applicable) a `fal_request_id` and a
  Storage `*_path`.

## Status enum (shared by frames, clips, reels)
```ts
type PipelineStatus = 'blank' | 'queued' | 'rendering' | 'done' | 'failed';
// blank     = not started (empty frame)
// queued    = enqueued to Trigger/fal, awaiting a worker
// rendering = fal/Remotion actively producing
// done      = artifact stored, path populated
// failed    = see error_message; user can retry (redo)
```

## Entities

```ts
interface Project {
  project_id: string;
  owner_user_id: string;          // single-user MVP, but scoped from day one
  project_name: string;           // shown in the projects rail
  reel_length_seconds: number;    // 10..60
  clip_count: number;             // 2..6  → implies clip_count + 1 frames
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
  scene_index: number;            // 1..clip_count  (one scene per clip)
  scene_title: string;            // e.g. "Cold open"
  scene_description: string;      // the brief the AI wrote / user edited
  scene_span_label: string;       // e.g. "0–8s" (display only)
  created_at: string;
}

interface Frame {
  frame_id: string;
  project_id: string;
  frame_index: number;            // 0..clip_count  (N+1 keyframes)
  frame_role: 'open' | 'seam' | 'close';
  source_scene_indices: number[]; // F0→[1], Fk→[k,k+1], FN→[clip_count]  (the blend rule)
  image_prompt: string;           // AI-authored, user-editable
  reference_ids: string[];        // ReferenceAsset ids attached to THIS frame's prompt
  status: PipelineStatus;
  image_path: string | null;      // Supabase Storage path once done
  fal_request_id: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface Clip {
  clip_id: string;
  project_id: string;
  clip_index: number;             // 1..clip_count
  start_frame_index: number;      // = clip_index - 1
  end_frame_index: number;        // = clip_index        (shared seam: end of i == start of i+1)
  duration_seconds: number;       // reel_length_seconds / clip_count (default; editable)
  trim_in_seconds: number;        // editor in-point (default 0)
  trim_out_seconds: number;       // editor out-point (default duration_seconds)
  status: PipelineStatus;
  video_path: string | null;
  fal_request_id: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface ReferenceAsset {
  reference_id: string;
  project_id: string;
  reference_kind: 'character' | 'style' | 'setting';
  asset_name: string;             // e.g. "barista_look.jpg"
  image_path: string;             // Supabase Storage path
  created_at: string;
}

interface Reel {
  reel_id: string;
  project_id: string;
  status: PipelineStatus;         // stitch render state
  video_path: string | null;     // final ≤60s MP4
  captions: Record<'youtube' | 'tiktok' | 'instagram', string> | null;
  created_at: string;
  updated_at: string;
}
```

## Invariants (enforce in code — CLAUDE.md Rule 5, deterministic)
- `frames.length === clip_count + 1`; `clips.length === clip_count`.
- `clip[i].start_frame_index === i` and `clip[i].end_frame_index === i + 1` (1-indexed clips → 0-indexed frames).
- `frame[0].role === 'open'`, `frame[clip_count].role === 'close'`, all others `'seam'`.
- `source_scene_indices`: F0 = [1]; F_k (0<k<N) = [k, k+1]; F_N = [N].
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
update `status` / `*_path`; Supabase Realtime pushes the row change; the UI flips blank→spinner→image with no
polling. (Design decision #2 in the master plan.)
