import { ReelSheelApp } from "@/components/ReelSheelApp";
import { StudioFrame } from "@/components/StudioFrame";

/**
 * `/studio` — the ReelSheel app shell.
 *
 * Renders the scale-to-fit 1440×900 artboard wrapping {@link ReelSheelApp}, the faithful
 * "Image Panel" build: a Library/Studio/Editing header nav over the active tab view (saved-image
 * gallery · the collapsible-rail + chat + 2×2 scene grid · the timeline editor + Publish).
 */
export default function StudioPage() {
  return (
    <StudioFrame>
      <ReelSheelApp />
    </StudioFrame>
  );
}
