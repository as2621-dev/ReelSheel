"use client";

/**
 * StudioView — the Studio tab: collapsible Library rail + Conversation + 2×2 scene grid.
 *
 * Ported from cc-imagegen.jsx `Studio` (:172–408). Holds the local `sections` state (the four
 * scenes), `sent` flags, and the library open/closed flag. Generation is faked with setTimeout
 * (mock pass); a Video "Send" lifts a clip into Editing via `onSendToEditing`.
 */

import type { EditClip } from "@/components/editing/types";
import { type ConversationMessageItem, ConversationPanel } from "@/components/studio/ConversationPanel";
import { LibraryRail } from "@/components/studio/LibraryRail";
import { type ModeConfig, SceneCell, type SceneMode, type SceneSection } from "@/components/studio/SceneCell";
import { nextHue } from "@/components/studio/visuals";
import { useEffect, useRef, useState } from "react";

/** Four "done" image candidates fanning out from a base hue. */
function makeImageCandidates(baseHue: number): { hue: number; status: "done" }[] {
  return [baseHue, (baseHue + 8) % 360, (baseHue + 20) % 360, (baseHue + 32) % 360].map((hue) => ({
    hue,
    status: "done",
  }));
}
/** Four placeholder candidates in the generating state. */
function makeGeneratingCandidates(): { hue: number; status: "gen" }[] {
  return [0, 1, 2, 3].map(() => ({ hue: 0, status: "gen" }));
}
/** Four finished audio takes (hue is irrelevant for the waveform). */
function makeAudioTakes(): { hue: number; status: "done" }[] {
  return [0, 1, 2, 3].map(() => ({ hue: 0, status: "done" }));
}

/** Seed scenes — the cozy-autumn-barista reel the prototype ships with. */
const SEED: SceneSection[] = [
  {
    n: 1,
    mode: "I",
    I: {
      status: "done",
      sel: 0,
      candidates: makeImageCandidates(26),
      prompt:
        "Macro detail, shallow focus — golden morning light catching the steam curling off a fresh espresso. Quiet, unhurried, warm grade.",
      refs: [
        { name: "Maya — lead", hue: 18 },
        { name: "Warm grade", hue: 48 },
      ],
    },
    A: {
      status: "empty",
      sel: 0,
      candidates: [],
      prompt: "Soft room tone — distant espresso hiss, a spoon against ceramic, warm and close.",
    },
    V: {
      status: "empty",
      sel: 0,
      candidates: [],
      prompt:
        "Slow push-in on the steam as it curls and dissipates; the light shifts gently. Subtle handheld drift, unhurried.",
      refImages: [],
      refAudio: null,
    },
  },
  {
    n: 2,
    mode: "I",
    I: {
      status: "done",
      sel: 2,
      candidates: makeImageCandidates(52),
      prompt:
        "The barista's hand reaches for the portafilter — the day beginning to move. Hold the warm light, widen slightly, keep it gentle.",
      refs: [
        { name: "Barista Theo", hue: 32 },
        { name: "Café window", hue: 60 },
      ],
    },
    A: {
      status: "empty",
      sel: 0,
      candidates: [],
      prompt: "Low café murmur rising gently, a chair scrape, the machine warming up.",
    },
    V: {
      status: "empty",
      sel: 0,
      candidates: [],
      prompt:
        "The hand moves to the portafilter in one unhurried gesture; a soft rack focus from the cup to the hands.",
      refImages: [],
      refAudio: null,
    },
  },
  {
    n: 3,
    mode: "I",
    I: {
      status: "gen",
      sel: 0,
      candidates: makeGeneratingCandidates(),
      prompt:
        "The hero pour — milk lands, crema blooms, light flares across the cup. The single most shareable frame of the reel.",
      refs: [{ name: "Cup detail", hue: 12 }],
    },
    A: {
      status: "empty",
      sel: 0,
      candidates: [],
      prompt: "A swell of warm jazz piano as the pour lands — bright, hopeful, brief.",
    },
    V: {
      status: "empty",
      sel: 0,
      candidates: [],
      prompt:
        "The pour lands in real time — milk folds into crema, a soft light flare blooms across the cup and settles.",
      refImages: [],
      refAudio: null,
    },
  },
  {
    n: 4,
    mode: "I",
    I: {
      status: "empty",
      sel: 0,
      candidates: [],
      prompt:
        "A calm pull-back across the room, warmth spreading. Soft end card easing toward the logo — “Stay a while.”",
      refs: [{ name: "Sunlit bedroom", hue: 40 }],
    },
    A: {
      status: "empty",
      sel: 0,
      candidates: [],
      prompt: "Settling ambience easing into a soft melodic tag under the end card.",
    },
    V: {
      status: "empty",
      sel: 0,
      candidates: [],
      prompt: "A gentle pull-back revealing the warm room, then a slow fade easing toward the end card.",
      refImages: [],
      refAudio: null,
    },
  },
];

const studioMessages: ConversationMessageItem[] = [
  { who: "me", node: "A day in the life of a cozy autumn coffee shop barista — warm, cinematic, unhurried." },
  {
    who: "ai",
    node: "Here's a 30s arc: a quiet open, the barista finding their rhythm, a hero pour, then a calm resolution. Want me to sketch the four key images?",
  },
  { who: "me", node: "Yes. Keep Maya as the lead and lean on the warm grade." },
  {
    who: "ai",
    node: "Done — Maya carries scenes 1–2, warm grade throughout. Each image holds shallow focus and golden light. Look good to generate?",
  },
  { who: "me", node: "Looks great — go ahead." },
  {
    who: "ai",
    full: true,
    node: (
      <>
        Splitting the reel into <strong>four scenes</strong>. Generate image, audio, or video for any scene with the I /
        A / V toggle. Send a video to Editing when you're happy.
        <div style={{ marginTop: 9, display: "flex", flexDirection: "column", gap: 5 }}>
          {SEED.map((section) => (
            <div key={section.n} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11.5 }}>
              <span
                style={{
                  width: 17,
                  height: 17,
                  flex: "none",
                  borderRadius: 5,
                  background: "var(--accent-soft)",
                  color: "var(--accent-strong)",
                  display: "grid",
                  placeItems: "center",
                  fontFamily: "var(--mono)",
                  fontSize: 10,
                  fontWeight: 700,
                }}
              >
                {section.n}
              </span>
              <span style={{ fontWeight: 700, color: "var(--text)", whiteSpace: "nowrap" }}>Scene {section.n}</span>
            </div>
          ))}
        </div>
      </>
    ),
  },
];

interface StudioViewProps {
  /** Lift a finished video clip into the Editing timeline. */
  onSendToEditing: (clip: EditClip) => void;
}

export function StudioView({ onSendToEditing }: StudioViewProps) {
  const [sections, setSections] = useState<SceneSection[]>(SEED);
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const [libraryOpen, setLibraryOpen] = useState(true);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const setMode = (sceneIndex: number, mode: SceneMode) =>
    setSections((current) => current.map((section, index) => (index === sceneIndex ? { ...section, mode } : section)));

  const pickCandidate = (sceneIndex: number, mode: SceneMode, candidateIndex: number) =>
    setSections((current) =>
      current.map((section, index) =>
        index === sceneIndex ? { ...section, [mode]: { ...section[mode], sel: candidateIndex } } : section,
      ),
    );

  const runGeneration = (sceneIndex: number, mode: SceneMode) => {
    setSections((current) =>
      current.map((section, index) =>
        index === sceneIndex
          ? { ...section, [mode]: { ...section[mode], status: "gen", sel: 0, candidates: makeGeneratingCandidates() } }
          : section,
      ),
    );
    setSent((previous) => {
      const next = { ...previous };
      delete next[`${sceneIndex}-${mode}`];
      return next;
    });
    const timer = setTimeout(() => {
      setSections((current) =>
        current.map((section, index) => {
          if (index !== sceneIndex) return section;
          const candidates: ModeConfig["candidates"] =
            mode === "A" ? makeAudioTakes() : [0, 1, 2, 3].map(() => ({ hue: nextHue(), status: "done" }));
          return { ...section, [mode]: { ...section[mode], status: "done", candidates } };
        }),
      );
    }, 1700);
    timers.current.push(timer);
  };

  /* I/A → this scene's Video references; V → the Editing timeline. The arrow becomes a check. */
  const sendAction = (sceneIndex: number) => {
    const section = sections[sceneIndex];
    const mode = section.mode;
    if (sent[`${sceneIndex}-${mode}`]) return;

    if (mode === "I") {
      const candidate = section.I.candidates[section.I.sel];
      const name = `Scene ${section.n} · v${section.I.sel + 1}`;
      setSections((current) =>
        current.map((scene, index) =>
          index === sceneIndex && !(scene.V.refImages ?? []).some((ref) => ref.name === name)
            ? {
                ...scene,
                V: {
                  ...scene.V,
                  refImages: [...(scene.V.refImages ?? []), { name, hue: candidate ? candidate.hue : 40 }],
                },
              }
            : scene,
        ),
      );
    } else if (mode === "A") {
      setSections((current) =>
        current.map((scene, index) =>
          index === sceneIndex
            ? { ...scene, V: { ...scene.V, refAudio: { name: `Scene ${scene.n} · take ${scene.A.sel + 1}` } } }
            : scene,
        ),
      );
    } else {
      const candidate = section.V.candidates[section.V.sel];
      onSendToEditing({
        id: `e${sceneIndex}_${Date.now()}`,
        scene: section.n,
        hue: candidate ? candidate.hue : 150,
        durationSeconds: 6,
        trimIn: 0,
        trimOut: 6,
      });
    }
    setSent((previous) => ({ ...previous, [`${sceneIndex}-${mode}`]: true }));
  };

  return (
    <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
      <LibraryRail collapsible open={libraryOpen} onToggle={() => setLibraryOpen((open) => !open)} width={264} />
      <ConversationPanel messages={studioMessages} placeholder="Refine the script or a single scene…" />
      <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", background: "var(--bg)" }}>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            padding: 14,
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gridTemplateRows: "1fr 1fr",
            gap: 14,
          }}
        >
          {sections.map((section, sceneIndex) => (
            <SceneCell
              key={section.n}
              section={section}
              isSent={!!sent[`${sceneIndex}-${section.mode}`]}
              onSetMode={(mode) => setMode(sceneIndex, mode)}
              onPickCandidate={(candidateIndex) => pickCandidate(sceneIndex, section.mode, candidateIndex)}
              onRun={() => runGeneration(sceneIndex, section.mode)}
              onSend={() => sendAction(sceneIndex)}
            />
          ))}
        </div>
      </main>
    </div>
  );
}
