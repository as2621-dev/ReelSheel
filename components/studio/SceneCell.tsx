"use client";

/**
 * SceneCell + sub-parts — one cell of the Studio 2×2 grid.
 *
 * Ported from cc-imagegen.jsx `Cell`/`Hero`/`ModeToggle`/`Dots`/`RefImages`/`ActionBtn`
 * (:214–373). Each cell shows the active mode (I/A/V): a 9:16 hero, candidate dots, a prompt
 * readout, references, and a Generate/Regenerate action. Handlers are passed in from StudioView.
 */

import { GI, Plate, Waveform } from "@/components/studio/visuals";
import { useState } from "react";

export type SceneMode = "I" | "A" | "V";
export const MODE_LABEL: Record<SceneMode, string> = { I: "Image", A: "Audio", V: "Video" };

export interface SceneRef {
  name: string;
  hue: number;
}
export interface SceneCandidate {
  hue: number;
  status: "done" | "gen";
}

/** Per-mode config inside a scene. `refs` is I-only; `refImages`/`refAudio` are V-only. */
export interface ModeConfig {
  status: "done" | "empty" | "gen";
  sel: number;
  candidates: SceneCandidate[];
  prompt: string;
  refs?: SceneRef[];
  refImages?: SceneRef[];
  refAudio?: { name: string } | null;
}

export interface SceneSection {
  n: number;
  mode: SceneMode;
  I: ModeConfig;
  A: ModeConfig;
  V: ModeConfig;
}

const sectionTag = {
  fontFamily: "var(--mono)",
  fontSize: 9,
  letterSpacing: ".07em",
  textTransform: "uppercase" as const,
  color: "var(--text-3)",
};
const hintStyle = {
  fontFamily: "var(--mono)",
  fontSize: 9.5,
  color: "var(--text-3)",
  border: "1.5px dashed var(--border-2)",
  borderRadius: 9,
  padding: "9px 11px",
  lineHeight: 1.4,
};

function ModeToggle({ mode, onPick }: { mode: SceneMode; onPick: (mode: SceneMode) => void }) {
  return (
    <div
      style={{
        display: "flex",
        gap: 2,
        padding: 2,
        borderRadius: 9,
        background: "var(--surface-3)",
        border: "1px solid var(--border)",
      }}
    >
      {(["I", "A", "V"] as SceneMode[]).map((modeKey) => {
        const on = modeKey === mode;
        return (
          <button
            key={modeKey}
            type="button"
            onClick={() => onPick(modeKey)}
            title={MODE_LABEL[modeKey]}
            style={{
              width: 26,
              height: 22,
              borderRadius: 6,
              border: "none",
              cursor: "pointer",
              fontFamily: "var(--mono)",
              fontSize: 11.5,
              fontWeight: 800,
              background: on ? "var(--accent)" : "transparent",
              color: on ? "#fff" : "var(--text-3)",
              boxShadow: on ? "var(--shadow-sm)" : "none",
            }}
          >
            {modeKey}
          </button>
        );
      })}
    </div>
  );
}

function Dots({ cfg, onPick }: { cfg: ModeConfig; onPick: (candidateIndex: number) => void }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, height: 12 }}>
      {cfg.candidates.map((_, candidateIndex) => {
        const on = candidateIndex === cfg.sel;
        const setBreak = candidateIndex > 0 && candidateIndex % 2 === 0;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed candidate slots, never reordered
          <div key={candidateIndex} style={{ display: "contents" }}>
            {setBreak && <span style={{ width: 1, height: 11, background: "var(--border-2)", margin: "0 3px" }} />}
            <button
              type="button"
              onClick={() => onPick(candidateIndex)}
              title={`Candidate ${candidateIndex + 1}`}
              style={{
                width: on ? 22 : 9,
                height: 9,
                borderRadius: 999,
                border: "none",
                padding: 0,
                cursor: "pointer",
                background: on ? "var(--accent)" : "var(--border-2)",
                transition: "width .16s, background .16s",
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

function RefThumb({ item, size = 54 }: { item: SceneRef; size?: number }) {
  const [hover, setHover] = useState(false);
  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      title={item.name}
      style={{
        position: "relative",
        width: size,
        height: size,
        flex: "none",
        borderRadius: 10,
        overflow: "hidden",
        border: "1px solid var(--border)",
        boxShadow: "var(--shadow-sm)",
        cursor: "pointer",
      }}
    >
      <Plate hue={item.hue} radius={10} />
      {hover && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "flex-end",
            padding: "5px 6px",
            background: "linear-gradient(180deg, transparent 40%, rgba(0,0,0,.6))",
          }}
        >
          <span
            style={{
              fontSize: 9.5,
              fontWeight: 600,
              color: "#fff",
              lineHeight: 1.18,
              textShadow: "0 1px 2px rgba(0,0,0,.5)",
            }}
          >
            {item.name}
          </span>
        </div>
      )}
    </div>
  );
}

function RefImages({ items }: { items: SceneRef[] }) {
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {items.map((item) => (
        <RefThumb key={item.name} item={item} />
      ))}
    </div>
  );
}

function Hero({
  section,
  cfg,
  isSent,
  onSend,
}: { section: SceneSection; cfg: ModeConfig; isSent: boolean; onSend: () => void }) {
  const generating = cfg.status === "gen";
  const empty = cfg.status === "empty";
  const current = cfg.candidates[cfg.sel] ?? cfg.candidates[0];
  return (
    <div
      style={{
        position: "relative",
        height: 334,
        aspectRatio: "9 / 16",
        flex: "none",
        borderRadius: 12,
        overflow: "hidden",
        border: "1px solid var(--border)",
        boxShadow: "var(--shadow-sm)",
        background: generating ? "var(--accent-soft)" : "var(--surface-2)",
      }}
    >
      {generating ? (
        <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", gap: 10 }}>
          <span className="cc-scan" />
          <span
            style={{
              width: 28,
              height: 28,
              borderRadius: "50%",
              border: "3px solid color-mix(in oklab, var(--accent) 25%, transparent)",
              borderTopColor: "var(--accent)",
              animation: "cc-spin .8s linear infinite",
            }}
          />
          <span style={{ fontFamily: "var(--mono)", fontSize: 9.5, color: "var(--accent-strong)" }}>rendering…</span>
        </div>
      ) : empty ? (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeItems: "center",
            alignContent: "center",
            gap: 9,
            background: "var(--bg-2)",
          }}
        >
          <span
            style={{
              width: 40,
              height: 40,
              borderRadius: 11,
              background: "var(--surface)",
              border: "1px solid var(--border)",
              display: "grid",
              placeItems: "center",
              color: "var(--text-3)",
            }}
          >
            {section.mode === "A" ? (
              <GI.music width={18} />
            ) : section.mode === "V" ? (
              <GI.play width={18} />
            ) : (
              <GI.image width={18} />
            )}
          </span>
          <span style={{ fontFamily: "var(--mono)", fontSize: 9.5, color: "var(--text-3)" }}>not generated yet</span>
        </div>
      ) : (
        <>
          {section.mode === "A" ? <Waveform /> : <Plate hue={current?.hue ?? 40} radius={0} />}
          {section.mode === "V" && (
            <span
              style={{
                position: "absolute",
                top: "50%",
                left: "50%",
                transform: "translate(-50%,-50%)",
                width: 46,
                height: 46,
                borderRadius: "50%",
                background: "rgba(255,255,255,.94)",
                display: "grid",
                placeItems: "center",
                boxShadow: "0 4px 14px -4px rgba(0,0,0,.5)",
              }}
            >
              <GI.play width={17} style={{ color: "var(--text)", marginLeft: 3 }} />
            </span>
          )}
          <button
            type="button"
            onClick={onSend}
            title={
              isSent
                ? section.mode === "V"
                  ? "Sent to Editing"
                  : "Sent to Video references"
                : section.mode === "V"
                  ? "Send this video to Editing"
                  : "Send the selected variation to this scene's Video references"
            }
            style={{
              position: "absolute",
              top: 8,
              right: 8,
              width: 30,
              height: 30,
              borderRadius: 9,
              border: "none",
              display: "grid",
              placeItems: "center",
              cursor: "pointer",
              background: isSent ? "#fff" : "var(--accent)",
              color: isSent ? "var(--accent-strong)" : "#fff",
              boxShadow: isSent
                ? "var(--shadow-sm)"
                : "0 2px 8px -3px color-mix(in oklab, var(--accent) 60%, transparent)",
            }}
          >
            {isSent ? <GI.check width={16} /> : <GI.send width={16} />}
          </button>
        </>
      )}
    </div>
  );
}

function ActionBtn({ cfg, mode, onRun }: { cfg: ModeConfig; mode: SceneMode; onRun: () => void }) {
  const generating = cfg.status === "gen";
  const fresh = cfg.status === "empty";
  return (
    <button
      type="button"
      onClick={() => !generating && onRun()}
      disabled={generating}
      style={{
        marginTop: "auto",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        height: 38,
        flex: "none",
        borderRadius: 10,
        border: fresh ? "none" : "1px solid var(--border-2)",
        background: generating ? "var(--surface-2)" : fresh ? "var(--accent)" : "var(--surface)",
        color: generating ? "var(--text-3)" : fresh ? "#fff" : "var(--text)",
        fontSize: 12.5,
        fontWeight: 700,
        cursor: generating ? "default" : "pointer",
        fontFamily: "inherit",
        boxShadow: fresh ? "0 2px 10px -3px color-mix(in oklab, var(--accent) 60%, transparent)" : "var(--shadow-sm)",
      }}
    >
      {generating ? (
        <>
          <span
            style={{
              width: 13,
              height: 13,
              borderRadius: "50%",
              border: "2px solid color-mix(in oklab, var(--accent) 30%, transparent)",
              borderTopColor: "var(--accent)",
              animation: "cc-spin .7s linear infinite",
            }}
          />{" "}
          {fresh ? "Generating…" : "Working…"}
        </>
      ) : fresh ? (
        <>
          <GI.sparkle width={15} /> Generate {MODE_LABEL[mode].toLowerCase()}
        </>
      ) : (
        <>
          <GI.redo width={15} style={{ color: "var(--accent-strong)" }} /> Regenerate
        </>
      )}
    </button>
  );
}

interface SceneCellProps {
  section: SceneSection;
  isSent: boolean;
  onSetMode: (mode: SceneMode) => void;
  onPickCandidate: (candidateIndex: number) => void;
  onRun: () => void;
  onSend: () => void;
}

export function SceneCell({ section, isSent, onSetMode, onPickCandidate, onRun, onSend }: SceneCellProps) {
  const cfg = section[section.mode];
  const showDots = cfg.status === "done" && cfg.candidates.length > 0;
  const anyGen = section.I.status === "gen" || section.A.status === "gen" || section.V.status === "gen";
  const anyDone = section.I.status === "done" || section.A.status === "done" || section.V.status === "done";

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        border: "1px solid var(--border)",
        borderRadius: 14,
        background: "var(--surface)",
        boxShadow: "var(--shadow-sm)",
        overflow: "hidden",
        minHeight: 0,
      }}
    >
      <div
        style={{
          flex: "none",
          height: 38,
          display: "flex",
          alignItems: "center",
          gap: 9,
          padding: "0 12px",
          borderBottom: "1px solid var(--border)",
          background: "var(--surface-2)",
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 800, letterSpacing: "-.01em", whiteSpace: "nowrap", flex: "none" }}>
          Scene {section.n}
        </span>
        {anyGen ? (
          <span
            title="Generating…"
            style={{
              width: 14,
              height: 14,
              flex: "none",
              borderRadius: "50%",
              border: "2px solid color-mix(in oklab, var(--accent) 28%, transparent)",
              borderTopColor: "var(--accent)",
              animation: "cc-spin .7s linear infinite",
            }}
          />
        ) : anyDone ? (
          <span
            title="Idle — nothing processing"
            style={{
              width: 16,
              height: 16,
              flex: "none",
              borderRadius: "50%",
              background: "var(--accent-soft)",
              color: "var(--accent-strong)",
              display: "grid",
              placeItems: "center",
            }}
          >
            <GI.check width={11} />
          </span>
        ) : null}
        <span style={{ marginLeft: "auto" }}>
          <ModeToggle mode={section.mode} onPick={onSetMode} />
        </span>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: "flex", gap: 12, padding: 10 }}>
        <div style={{ flex: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
          <Hero section={section} cfg={cfg} isSent={isSent} onSend={onSend} />
          {showDots ? <Dots cfg={cfg} onPick={onPickCandidate} /> : <div style={{ height: 12 }} />}
        </div>

        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 11 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 5, minHeight: 0, flex: 1 }}>
            <span style={sectionTag}>Prompt</span>
            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                fontSize: 11.5,
                lineHeight: 1.5,
                color: "var(--text-2)",
                borderRadius: 9,
                background: "var(--surface-2)",
                border: "1px solid var(--border)",
                padding: "8px 10px",
                textWrap: "pretty",
              }}
            >
              {cfg.prompt}
            </div>
          </div>

          {section.mode === "I" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: "none" }}>
              <span style={sectionTag}>References</span>
              <RefImages items={cfg.refs ?? []} />
            </div>
          )}

          {section.mode === "V" && (
            <>
              <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: "none" }}>
                <span style={sectionTag}>Reference images</span>
                {cfg.refImages?.length ? (
                  <RefImages items={cfg.refImages} />
                ) : (
                  <span style={hintStyle}>
                    Send an image from the <b style={{ color: "var(--accent-strong)" }}>I</b> tab
                  </span>
                )}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, flex: "none" }}>
                <span style={sectionTag}>Reference audio</span>
                {cfg.refAudio ? (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      padding: "5px 11px 5px 8px",
                      borderRadius: 999,
                      background: "var(--surface-2)",
                      border: "1px solid var(--border)",
                      alignSelf: "flex-start",
                    }}
                  >
                    <GI.music width={13} style={{ color: "var(--accent-strong)" }} />
                    <span style={{ fontSize: 10.5, fontWeight: 600, color: "var(--text)" }}>{cfg.refAudio.name}</span>
                  </span>
                ) : (
                  <span style={hintStyle}>
                    Send audio from the <b style={{ color: "var(--accent-strong)" }}>A</b> tab
                  </span>
                )}
              </div>
            </>
          )}

          <ActionBtn cfg={cfg} mode={section.mode} onRun={onRun} />
        </div>
      </div>
    </div>
  );
}
