import { StudioFrame } from "@/components/StudioFrame";

/**
 * `/studio` — the ReelSheel Studio shell.
 *
 * For Phase 1 this renders the scale-to-fit 1440×900 artboard with its header only; the real
 * three-column Studio body (rail / chat / pipeline) arrives in Phase 3. The frame body is left
 * empty (an `--bg` canvas) deliberately.
 */
export default function StudioPage() {
  return (
    <StudioFrame>
      <div style={{ flex: 1, minHeight: 0, background: "var(--bg)" }} />
    </StudioFrame>
  );
}
