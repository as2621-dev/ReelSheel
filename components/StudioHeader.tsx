/**
 * StudioHeader — the 56px Studio top bar inside the 1440×900 artboard.
 *
 * Anatomy (from reference/design-language.md, lifted from concepts.css `.cc-mark`/`.cc-wordmark`):
 * - height 56, white surface, bottom border `--border`
 * - left: 28×28 green gradient `.cc-mark` (radius 8, accent→accent-strong) holding a film glyph
 * - "ReelSheel" wordmark: 17px, weight 800, letter-spacing −0.02em
 *
 * Nothing else lives here — chips / Share / Stitch were removed in the chat5 design pass.
 */

/**
 * Film-strip glyph rendered inside the brand mark.
 * Ported verbatim from `documents/design-handoff/cc-shared.jsx` (`S_Icon.film`).
 */
function FilmMarkIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ width: 15, height: 15, color: "#fff" }}
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
    </svg>
  );
}

/**
 * Renders the Studio header bar. Pure presentational component — no state.
 *
 * @example
 * <StudioHeader />
 */
export function StudioHeader() {
  return (
    <header
      style={{
        height: 56,
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "0 20px",
        borderBottom: "1px solid var(--border)",
        background: "var(--surface)",
      }}
    >
      <div
        style={{
          width: 28,
          height: 28,
          borderRadius: 8,
          background: "linear-gradient(150deg, var(--accent), var(--accent-strong))",
          display: "grid",
          placeItems: "center",
          flex: "none",
          boxShadow: "0 2px 8px -2px color-mix(in oklab, var(--accent) 60%, transparent)",
        }}
      >
        <FilmMarkIcon />
      </div>
      <span style={{ fontSize: 17, fontWeight: 800, letterSpacing: "-0.02em" }}>ReelSheel</span>
    </header>
  );
}
