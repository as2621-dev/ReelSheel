"use client";

import { type ReactNode, useState } from "react";
import { Button, ButtonStyles } from "@/components/ui/Button";
import { Chip, ChipStyles } from "@/components/ui/Chip";
import { MediaCard, MediaCardStyles } from "@/components/ui/MediaCard";
import { MiniDropdown, MiniDropdownStyles } from "@/components/ui/MiniDropdown";
import { Icon } from "@/lib/icons";

/**
 * /dev/primitives — visual showcase of every shared UI primitive in all its states.
 *
 * Exists to verify Sub-phase 4 primitives against the prototype (documents/design-handoff/).
 * Not a product route; it groups Button / Chip / MediaCard / MiniDropdown / Icon by component
 * and renders each documented state side-by-side for manual visual diff.
 */

const ICON_NAMES = Object.keys(Icon);

function Section({ title, children }: { title: string; children: ReactNode }): React.JSX.Element {
  return (
    <section style={{ marginBottom: 36 }}>
      <h2
        style={{
          fontFamily: "var(--mono)",
          fontSize: 11,
          letterSpacing: ".08em",
          textTransform: "uppercase",
          color: "var(--text-3)",
          marginBottom: 14,
        }}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({ children }: { children: ReactNode }): React.JSX.Element {
  return <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 18 }}>{children}</div>;
}

export default function PrimitivesShowcasePage(): React.JSX.Element {
  const [reelLength, setReelLength] = useState("30s");
  const [clipCount, setClipCount] = useState("4");

  return (
    <main
      style={{
        minHeight: "100vh",
        padding: "40px 48px",
        background: "var(--bg)",
        color: "var(--text)",
        fontFamily: "var(--font-sans), system-ui, sans-serif",
      }}
    >
      {/* Mount each primitive's scoped styles once. */}
      <ButtonStyles />
      <ChipStyles />
      <MediaCardStyles />
      <MiniDropdownStyles />

      <h1 style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-.02em", marginBottom: 28 }}>
        ReelSheel — UI primitives
      </h1>

      <Section title="Button — variants">
        <Row>
          <Button variant="primary">
            <Icon.play /> Generate
          </Button>
          <Button variant="default">Default</Button>
          <Button variant="ghost">Ghost</Button>
        </Row>
      </Section>

      <Section title="Button — size sm">
        <Row>
          <Button variant="primary" size="sm">
            <Icon.sparkle /> Primary sm
          </Button>
          <Button variant="default" size="sm">
            Default sm
          </Button>
          <Button variant="ghost" size="sm">
            <Icon.redo /> Ghost sm
          </Button>
        </Row>
      </Section>

      <Section title="Chip — status (ready / rendering / queued)">
        <Row>
          <Chip status="ready" />
          <Chip status="rendering" />
          <Chip status="queued" />
          <Chip status="ready">Ready · F1</Chip>
        </Row>
      </Section>

      <Section title="MediaCard — 9:16 states (done / gen / blank)">
        <Row>
          <div style={{ textAlign: "center" }}>
            <MediaCard status="done" width={132} frameTag="F0" />
            <p style={labelStyle}>done (striped)</p>
          </div>
          <div style={{ textAlign: "center" }}>
            <MediaCard status="done" width={132} frameTag="F1" showPlay />
            <p style={labelStyle}>done + play</p>
          </div>
          <div style={{ textAlign: "center" }}>
            <MediaCard status="gen" width={132} frameTag="F2" />
            <p style={labelStyle}>gen (accent + spinner)</p>
          </div>
          <div style={{ textAlign: "center" }}>
            <MediaCard status="blank" width={132} frameTag="F3" />
            <p style={labelStyle}>blank (queued)</p>
          </div>
        </Row>
      </Section>

      <Section title="MiniDropdown — opens upward (reel length / clip count)">
        <div style={{ display: "flex", gap: 14, marginTop: 80 }}>
          <MiniDropdown
            icon={<Icon.film />}
            value={reelLength}
            options={["10s", "15s", "20s", "30s", "45s", "60s"]}
            onChange={setReelLength}
          />
          <MiniDropdown
            icon={<Icon.layers />}
            value={clipCount}
            options={["2", "3", "4", "5", "6"]}
            renderOption={(optionValue) => `${optionValue} clips`}
            onChange={setClipCount}
          />
        </div>
      </Section>

      <Section title="Icon — full set">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 22 }}>
          {ICON_NAMES.map((iconName) => {
            const Glyph = Icon[iconName];
            return (
              <div key={iconName} style={{ textAlign: "center", color: "var(--text)" }}>
                <Glyph width={22} height={22} />
                <p style={labelStyle}>{iconName}</p>
              </div>
            );
          })}
        </div>
      </Section>
    </main>
  );
}

const labelStyle = {
  fontFamily: "var(--mono)",
  fontSize: 9,
  letterSpacing: ".05em",
  color: "var(--text-3)",
  marginTop: 8,
} as const;
