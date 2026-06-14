import { StudioFrame } from "@/components/StudioFrame";
import { StudioLayout } from "@/components/studio/StudioLayout";

/**
 * `/studio` — the ReelSheel Studio shell.
 *
 * Renders the scale-to-fit 1440×900 artboard (header + body). Phase 3 fills the body with
 * the three-column {@link StudioLayout} (projects rail / chat + composer / pipeline), driven
 * by the shared `useStudioState` store.
 */
export default function StudioPage() {
  return (
    <StudioFrame>
      <StudioLayout />
    </StudioFrame>
  );
}
