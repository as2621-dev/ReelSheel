"use client";

/**
 * visuals.tsx — shared placeholder visuals + icon set for the faithful ReelSheel views.
 *
 * Ported 1:1 from documents/design-handoff/concepts/cc-imagegen.jsx (`Plate`, `Waveform`,
 * `grad`/`igHue`, the `GI` icon map) and cc-shared.jsx (`Icon.film`/`Icon.image`). These are
 * reused across the Library, Studio and Editing views, so they live in one module.
 *
 * The hue helpers are deliberately stateful + `Math.random`-based to mirror the prototype's
 * "every generation gets a fresh tint" behaviour — they only ever run client-side from user
 * interactions (Generate / Send), never during render or SSR.
 */

import type { CSSProperties, SVGProps } from "react";

/** Build the 150° two-stop gradient the prototype uses for every placeholder plate. */
export function gradientForHue(hueDegrees: number): string {
  return `linear-gradient(150deg, hsl(${hueDegrees} 50% 76%), hsl(${(hueDegrees + 36) % 360} 46% 60%))`;
}

// Reason: module-level cursor so successive generations step through the hue wheel (prototype parity).
let nextHueCursor = 24;

/** Advance the shared hue cursor and return a fresh, slightly-jittered hue (0–359). */
export function nextHue(): number {
  nextHueCursor = (nextHueCursor + 43) % 360;
  return (nextHueCursor + Math.floor(Math.random() * 14)) % 360;
}

interface PlateProps {
  /** Base hue (degrees) driving the gradient + highlight. */
  hue: number;
  /** Corner radius in px (0 when the parent already clips). */
  radius?: number;
  /** Optional mono caption pinned bottom-left. */
  label?: string;
}

/**
 * Plate — the soft gradient stand-in for a generated image. A 150° gradient with a radial
 * highlight top-left and a darkened wash along the bottom edge.
 */
export function Plate({ hue, radius = 0, label }: PlateProps) {
  const highlightHue = (hue + 200) % 360;
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        borderRadius: radius,
        overflow: "hidden",
        background: gradientForHue(hue),
      }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: `radial-gradient(120% 80% at 28% 16%, hsla(${highlightHue},62%,88%,.55), transparent 60%)`,
        }}
      />
      <div
        style={{
          position: "absolute",
          left: "-10%",
          right: "-10%",
          bottom: "-8%",
          height: "54%",
          background: `linear-gradient(180deg, transparent, hsla(${hue},42%,38%,.42))`,
          filter: "blur(2px)",
        }}
      />
      {label && (
        <span
          style={{
            position: "absolute",
            bottom: 8,
            left: 9,
            fontFamily: "var(--mono)",
            fontSize: 9.5,
            color: "rgba(255,255,255,.92)",
            textShadow: "0 1px 3px rgba(0,0,0,.32)",
            letterSpacing: ".02em",
          }}
        >
          {label}
        </span>
      )}
    </div>
  );
}

interface WaveformProps {
  /** Number of bars in the waveform. */
  barCount?: number;
}

/** Waveform — the static audio placeholder shown when a scene is in Audio (A) mode. */
export function Waveform({ barCount = 30 }: WaveformProps) {
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "grid",
        placeItems: "center",
        background: "linear-gradient(160deg, var(--surface-2), var(--surface-3))",
      }}
    >
      <div
        style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 3, height: "46%", width: "78%" }}
      >
        {Array.from({ length: barCount }, (_, barIndex) => {
          const amplitude = Math.abs(Math.sin(barIndex * 0.7) * Math.cos(barIndex * 0.31));
          return { key: `wave-bar-${barIndex}`, amplitude };
        }).map((bar) => (
          <span
            key={bar.key}
            style={{
              flex: 1,
              height: `${18 + bar.amplitude * 82}%`,
              borderRadius: 3,
              background: "var(--accent-line)",
              opacity: 0.45 + 0.5 * bar.amplitude,
            }}
          />
        ))}
      </div>
      <span className="cc-label" style={{ position: "absolute", top: 10, left: 11 }}>
        audio
      </span>
    </div>
  );
}

type IconProps = SVGProps<SVGSVGElement> & { width?: number; style?: CSSProperties };

const strokeBase = {
  fill: "none" as const,
  stroke: "currentColor",
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

/**
 * GI — the icon set used across the three views, ported from cc-imagegen.jsx `GI` and
 * cc-shared.jsx `Icon`. Each entry is a typed functional component taking standard SVG props.
 */
export const GI = {
  plus: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={2} {...strokeBase} {...p}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  user: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={1.8} {...strokeBase} {...p}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </svg>
  ),
  scene: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={1.8} {...strokeBase} {...p}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 16l5-5 4 4 3-3 6 6" />
      <circle cx="9" cy="9" r="1.3" />
    </svg>
  ),
  redo: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={1.9} {...strokeBase} {...p}>
      <path d="M21 12a9 9 0 1 1-2.6-6.3M21 4v5h-5" />
    </svg>
  ),
  chevR: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={2.2} {...strokeBase} {...p}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  ),
  books: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={1.8} {...strokeBase} {...p}>
      <path d="M4 5v15M4 5a2 2 0 0 1 2-2h3v17H6a2 2 0 0 0-2 2M20 5v15M20 5a2 2 0 0 0-2-2h-3v17h3a2 2 0 0 1 2 2" />
    </svg>
  ),
  send: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={2} {...strokeBase} {...p}>
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  ),
  sparkle: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" {...p}>
      <path d="M12 2l1.7 5.4L19.2 9 13.7 10.6 12 16l-1.7-5.4L4.8 9l5.5-1.6Z" />
    </svg>
  ),
  music: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={1.9} {...strokeBase} {...p}>
      <path d="M9 18V5l11-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="17" cy="16" r="3" />
    </svg>
  ),
  play: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" {...p}>
      <path d="M7 4l13 8-13 8z" />
    </svg>
  ),
  pause: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" {...p}>
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  ),
  check: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={2.4} {...strokeBase} {...p}>
      <path d="M20 6L9 17l-5-5" />
    </svg>
  ),
  grid: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={1.8} {...strokeBase} {...p}>
      <rect x="3" y="3" width="7" height="7" rx="1.4" />
      <rect x="14" y="3" width="7" height="7" rx="1.4" />
      <rect x="3" y="14" width="7" height="7" rx="1.4" />
      <rect x="14" y="14" width="7" height="7" rx="1.4" />
    </svg>
  ),
  scissors: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={1.8} {...strokeBase} {...p}>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4L8.12 15.88M14.47 14.48L20 20M8.12 8.12L12 12" />
    </svg>
  ),
  send2: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={2} {...strokeBase} {...p}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  ),
  grip: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" {...p}>
      <circle cx="9" cy="6" r="1.6" />
      <circle cx="15" cy="6" r="1.6" />
      <circle cx="9" cy="12" r="1.6" />
      <circle cx="15" cy="12" r="1.6" />
      <circle cx="9" cy="18" r="1.6" />
      <circle cx="15" cy="18" r="1.6" />
    </svg>
  ),
  film: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={1.8} {...strokeBase} {...p}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
    </svg>
  ),
  image: (p: IconProps) => (
    <svg aria-hidden="true" viewBox="0 0 24 24" strokeWidth={1.8} {...strokeBase} {...p}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M21 16l-5-5-7 7" />
    </svg>
  ),
} as const;
