/**
 * Database types — hand-written mirror of `supabase/migrations/0001_init.sql`.
 *
 * These mirror the 4-keyframe / 1:1:1 model in `reference/api-contracts.md`.
 * Columns are snake_case (matching Postgres); the data-access layer (Sub-phase 4)
 * maps these to camelCase TS domain types.
 *
 * Shape follows the `supabase gen types typescript` convention (a `Database`
 * type with per-table `Row` / `Insert` / `Update`) so it can be swapped for a
 * generated file later without churn. Docker was unavailable at authoring time,
 * so this is hand-written from the SQL above rather than CLI-generated.
 */

/** Shared artifact lifecycle for frames, clips, and reels. */
export type PipelineStatus = 'blank' | 'queued' | 'rendering' | 'done' | 'failed';

/** Nano Banana Pro reference-role assignment. */
export type ReferenceKind = 'face' | 'pose' | 'style' | 'product' | 'background' | 'composition';

/** Conversation author role. */
export type ConversationRole = 'user' | 'assistant';

/** Caption set keyed by destination platform (stored as jsonb on `reels`). */
export type ReelCaptions = Record<'youtube' | 'tiktok' | 'instagram', string>;

/** Convenience alias for nullable timestamptz/text columns. */
type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export interface Database {
  public: {
    Tables: {
      projects: {
        Row: {
          project_id: string;
          owner_user_id: string;
          project_name: string;
          reel_length_seconds: number;
          clip_count: number;
          aspect_ratio: string;
          image_resolution: string;
          video_resolution: string;
          video_duration_seconds: number;
          video_tier: string;
          generate_audio: boolean;
          audio_track_path: string | null;
          gemini_batch_name: string | null;
          cost_images_usd: number;
          cost_clips_usd: number;
          cost_render_usd: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          project_id?: string;
          owner_user_id: string;
          project_name: string;
          reel_length_seconds?: number;
          clip_count?: number;
          aspect_ratio?: string;
          image_resolution?: string;
          video_resolution?: string;
          video_duration_seconds?: number;
          video_tier?: string;
          generate_audio?: boolean;
          audio_track_path?: string | null;
          gemini_batch_name?: string | null;
          cost_images_usd?: number;
          cost_clips_usd?: number;
          cost_render_usd?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          project_id?: string;
          owner_user_id?: string;
          project_name?: string;
          reel_length_seconds?: number;
          clip_count?: number;
          aspect_ratio?: string;
          image_resolution?: string;
          video_resolution?: string;
          video_duration_seconds?: number;
          video_tier?: string;
          generate_audio?: boolean;
          audio_track_path?: string | null;
          gemini_batch_name?: string | null;
          cost_images_usd?: number;
          cost_clips_usd?: number;
          cost_render_usd?: number;
          created_at?: string;
          updated_at?: string;
        };
      };
      conversation_messages: {
        Row: {
          message_id: string;
          project_id: string;
          role: ConversationRole;
          body: string;
          created_at: string;
        };
        Insert: {
          message_id?: string;
          project_id: string;
          role: ConversationRole;
          body: string;
          created_at?: string;
        };
        Update: {
          message_id?: string;
          project_id?: string;
          role?: ConversationRole;
          body?: string;
          created_at?: string;
        };
      };
      scenes: {
        Row: {
          scene_id: string;
          project_id: string;
          scene_index: number;
          scene_title: string;
          scene_description: string;
          scene_span_label: string;
          created_at: string;
        };
        Insert: {
          scene_id?: string;
          project_id: string;
          scene_index: number;
          scene_title: string;
          scene_description: string;
          scene_span_label: string;
          created_at?: string;
        };
        Update: {
          scene_id?: string;
          project_id?: string;
          scene_index?: number;
          scene_title?: string;
          scene_description?: string;
          scene_span_label?: string;
          created_at?: string;
        };
      };
      frames: {
        Row: {
          frame_id: string;
          project_id: string;
          frame_index: number;
          batch_key: string;
          image_prompt: string;
          reference_ids: string[];
          status: PipelineStatus;
          image_path: string | null;
          error_message: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          frame_id?: string;
          project_id: string;
          frame_index: number;
          batch_key: string;
          image_prompt?: string;
          reference_ids?: string[];
          status?: PipelineStatus;
          image_path?: string | null;
          error_message?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          frame_id?: string;
          project_id?: string;
          frame_index?: number;
          batch_key?: string;
          image_prompt?: string;
          reference_ids?: string[];
          status?: PipelineStatus;
          image_path?: string | null;
          error_message?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      clips: {
        Row: {
          clip_id: string;
          project_id: string;
          clip_index: number;
          source_frame_index: number;
          end_frame_index: number | null;
          video_prompt: string;
          motion: string;
          duration_seconds: number;
          trim_in_seconds: number;
          trim_out_seconds: number;
          audio_ref: string | null;
          keeper: boolean;
          attempts: number;
          status: PipelineStatus;
          video_path: string | null;
          fal_request_id: string | null;
          error_message: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          clip_id?: string;
          project_id: string;
          clip_index: number;
          source_frame_index: number;
          end_frame_index?: number | null;
          video_prompt?: string;
          motion?: string;
          duration_seconds?: number;
          trim_in_seconds?: number;
          trim_out_seconds?: number;
          audio_ref?: string | null;
          keeper?: boolean;
          attempts?: number;
          status?: PipelineStatus;
          video_path?: string | null;
          fal_request_id?: string | null;
          error_message?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          clip_id?: string;
          project_id?: string;
          clip_index?: number;
          source_frame_index?: number;
          end_frame_index?: number | null;
          video_prompt?: string;
          motion?: string;
          duration_seconds?: number;
          trim_in_seconds?: number;
          trim_out_seconds?: number;
          audio_ref?: string | null;
          keeper?: boolean;
          attempts?: number;
          status?: PipelineStatus;
          video_path?: string | null;
          fal_request_id?: string | null;
          error_message?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      reference_assets: {
        Row: {
          reference_id: string;
          project_id: string;
          reference_kind: ReferenceKind;
          asset_name: string;
          image_path: string;
          created_at: string;
        };
        Insert: {
          reference_id?: string;
          project_id: string;
          reference_kind: ReferenceKind;
          asset_name: string;
          image_path: string;
          created_at?: string;
        };
        Update: {
          reference_id?: string;
          project_id?: string;
          reference_kind?: ReferenceKind;
          asset_name?: string;
          image_path?: string;
          created_at?: string;
        };
      };
      reels: {
        Row: {
          reel_id: string;
          project_id: string;
          status: PipelineStatus;
          video_path: string | null;
          music_track_path: string | null;
          captions: ReelCaptions | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          reel_id?: string;
          project_id: string;
          status?: PipelineStatus;
          video_path?: string | null;
          music_track_path?: string | null;
          captions?: ReelCaptions | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          reel_id?: string;
          project_id?: string;
          status?: PipelineStatus;
          video_path?: string | null;
          music_track_path?: string | null;
          captions?: ReelCaptions | null;
          created_at?: string;
          updated_at?: string;
        };
      };
    };
    Views: Record<never, never>;
    Functions: Record<never, never>;
    Enums: {
      pipeline_status: PipelineStatus;
      reference_kind: ReferenceKind;
      conversation_role: ConversationRole;
    };
    CompositeTypes: Record<never, never>;
  };
}

// Row-type convenience aliases (used by the data-access layer in Sub-phase 4).
export type ProjectRow = Database['public']['Tables']['projects']['Row'];
export type ConversationMessageRow = Database['public']['Tables']['conversation_messages']['Row'];
export type SceneRow = Database['public']['Tables']['scenes']['Row'];
export type FrameRow = Database['public']['Tables']['frames']['Row'];
export type ClipRow = Database['public']['Tables']['clips']['Row'];
export type ReferenceAssetRow = Database['public']['Tables']['reference_assets']['Row'];
export type ReelRow = Database['public']['Tables']['reels']['Row'];

export type ProjectInsert = Database['public']['Tables']['projects']['Insert'];
export type ConversationMessageInsert = Database['public']['Tables']['conversation_messages']['Insert'];
export type SceneInsert = Database['public']['Tables']['scenes']['Insert'];
export type FrameInsert = Database['public']['Tables']['frames']['Insert'];
export type ClipInsert = Database['public']['Tables']['clips']['Insert'];
export type ReferenceAssetInsert = Database['public']['Tables']['reference_assets']['Insert'];
export type ReelInsert = Database['public']['Tables']['reels']['Insert'];

export type { Json };
