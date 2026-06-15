/**
 * Shared editing types — the clip model passed from Studio (Send → Editing) into the
 * Editing timeline. Mirrors the prototype's plain clip object (cc-imagegen.jsx:209,783–787).
 */

/** One clip on the Editing timeline. `trimIn`/`trimOut` are the cut window within `durationSeconds`. */
export interface EditClip {
  id: string;
  /** Originating Studio scene number (1-based), shown as the S{n} tag. */
  scene: number;
  /** Placeholder gradient hue for the clip's plate. */
  hue: number;
  /** Full source duration in seconds. */
  durationSeconds: number;
  /** Trim-in point (seconds from clip start). */
  trimIn: number;
  /** Trim-out point (seconds from clip start). */
  trimOut: number;
}
