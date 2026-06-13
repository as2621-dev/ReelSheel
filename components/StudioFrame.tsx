"use client";

import { type ReactNode, useEffect, useState } from "react";
import { StudioHeader } from "./StudioHeader";

/** Fixed artboard dimensions — the whole app is designed at 1440×900 and scaled to fit. */
const ARTBOARD_WIDTH = 1440;
const ARTBOARD_HEIGHT = 900;

/**
 * Compute the scale factor that fits the 1440×900 artboard inside the viewport without
 * overflow or letterboxing artifacts beyond the unavoidable aspect-ratio margins.
 *
 * Mirrors `StudioApp` in `documents/design-handoff/cc-studio.jsx`:
 *   min(window.innerWidth / 1440, window.innerHeight / 900)
 *
 * @returns The scale multiplier (e.g. 0.75 means the frame renders at 75% size).
 */
function computeFitScale(): number {
  // Reason: guard SSR / non-browser environments where `window` is undefined.
  if (typeof window === "undefined") {
    return 1;
  }
  return Math.min(window.innerWidth / ARTBOARD_WIDTH, window.innerHeight / ARTBOARD_HEIGHT);
}

interface StudioFrameProps {
  /** Body content rendered below the header inside the artboard (Studio columns land in Phase 3). */
  children?: ReactNode;
}

/**
 * StudioFrame — the centered, scale-to-fit 1440×900 artboard.
 *
 * Renders a warm `#e8e6e1` backdrop filling the viewport, with the artboard centered inside it
 * and scaled by {@link computeFitScale} on mount and on every resize. The artboard itself carries
 * `--shadow-lg`, radius 14, and `overflow: hidden` per reference/design-language.md.
 *
 * @example
 * <StudioFrame>
 *   <div>studio body</div>
 * </StudioFrame>
 */
export function StudioFrame({ children }: StudioFrameProps) {
  // Reason: start at 1 (matches SSR) so the first client paint doesn't jump; the effect
  // immediately recomputes the real fit scale on mount.
  const [fitScale, setFitScale] = useState(1);

  useEffect(() => {
    const applyFitScale = () => setFitScale(computeFitScale());
    applyFitScale();
    window.addEventListener("resize", applyFitScale);
    return () => window.removeEventListener("resize", applyFitScale);
  }, []);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "#e8e6e1",
        display: "grid",
        placeItems: "center",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          width: ARTBOARD_WIDTH,
          height: ARTBOARD_HEIGHT,
          transform: `scale(${fitScale})`,
          transformOrigin: "center",
          boxShadow: "var(--shadow-lg)",
          borderRadius: 14,
          overflow: "hidden",
          background: "var(--bg)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <StudioHeader />
        {children}
      </div>
    </div>
  );
}
