"use client";

/**
 * EditingStage — the Editing tab's right side: a large 9:16 final-cut preview monitor over a
 * tall timeline. Ported from cc-imagegen.jsx `EditingStage` (:517–681). Clips drag to reorder,
 * the white handles trim each end, the track scrubs, and play animates a playhead. Local state.
 */

import type { EditClip } from "@/components/editing/types";
import { GI, Plate } from "@/components/studio/visuals";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";

interface EditingStageProps {
  clips: EditClip[];
  setClips: (updater: (clips: EditClip[]) => EditClip[]) => void;
  onPublish: () => void;
}

export function EditingStage({ clips, setClips, onPublish }: EditingStageProps) {
  const [playing, setPlaying] = useState(false);
  const [playheadSeconds, setPlayheadSeconds] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(760);
  const dragId = useRef<string | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);

  let accumulated = 0;
  const segments = clips.map((clip) => {
    const length = Math.max(0.1, clip.trimOut - clip.trimIn);
    const segment = { ...clip, start: accumulated, length };
    accumulated += length;
    return segment;
  });
  const total = accumulated || 1;
  const pxPerSecond = trackWidth / total;
  const playingSegment =
    segments.find((segment) => playheadSeconds >= segment.start && playheadSeconds < segment.start + segment.length) ??
    segments[0];

  useEffect(() => {
    const element = trackRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setTrackWidth(element.clientWidth));
    observer.observe(element);
    setTrackWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    let raf: number;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setPlayheadSeconds((time) => {
        const next = time + dt;
        if (next >= total) {
          setPlaying(false);
          return total;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, total]);

  const togglePlay = () => {
    if (!clips.length) return;
    setPlaying((isPlaying) => {
      if (!isPlaying && playheadSeconds >= total - 0.05) setPlayheadSeconds(0);
      return !isPlaying;
    });
  };

  const trimDrag = (clipIndex: number, edge: "in" | "out") => (event: ReactPointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const original = clips[clipIndex];
    document.body.style.userSelect = "none";
    const move = (moveEvent: PointerEvent) => {
      const delta = (moveEvent.clientX - startX) / pxPerSecond;
      setClips((current) =>
        current.map((clip, index) => {
          if (index !== clipIndex) return clip;
          if (edge === "in")
            return { ...clip, trimIn: Math.min(Math.max(0, original.trimIn + delta), clip.trimOut - 0.5) };
          return {
            ...clip,
            trimOut: Math.max(Math.min(clip.durationSeconds, original.trimOut + delta), clip.trimIn + 0.5),
          };
        }),
      );
    };
    const up = () => {
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const reorder = (toIndex: number) => {
    const id = dragId.current;
    if (id == null) return;
    setClips((current) => {
      const from = current.findIndex((clip) => clip.id === id);
      if (from < 0 || from === toIndex) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const scrub = (event: ReactPointerEvent) => {
    if (!clips.length) return;
    const set = (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPlayheadSeconds(Math.min(Math.max(0, ((clientX - rect.left) / rect.width) * total), total));
    };
    set(event.clientX);
    const move = (moveEvent: PointerEvent) => set(moveEvent.clientX);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <main
      style={{
        flex: 1,
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        background: "var(--bg)",
        padding: 20,
        gap: 14,
      }}
    >
      {/* toolbar with Publish */}
      <div style={{ flex: "none", height: 40, display: "flex", alignItems: "center", gap: 10 }}>
        <span className="cc-label">Final cut</span>
        <span style={{ fontFamily: "var(--mono)", fontSize: 11, color: "var(--text-3)" }}>
          {clips.length} clip{clips.length === 1 ? "" : "s"} · {total.toFixed(1)}s
        </span>
        <button
          type="button"
          onClick={onPublish}
          disabled={!clips.length}
          title="Publish to Instagram, TikTok & YouTube"
          style={{
            marginLeft: "auto",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            height: 38,
            padding: "0 18px",
            borderRadius: 10,
            border: "none",
            background: clips.length ? "var(--accent)" : "var(--surface-2)",
            color: clips.length ? "#fff" : "var(--text-3)",
            fontSize: 13.5,
            fontWeight: 700,
            cursor: clips.length ? "pointer" : "default",
            fontFamily: "inherit",
            boxShadow: clips.length ? "0 2px 10px -3px color-mix(in oklab, var(--accent) 60%, transparent)" : "none",
          }}
        >
          <GI.send width={16} /> Publish
        </button>
      </div>

      {/* TOP: final preview */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
        }}
      >
        <div
          style={{
            position: "relative",
            height: "min(540px, 100%)",
            aspectRatio: "9 / 16",
            borderRadius: 16,
            overflow: "hidden",
            border: "1px solid var(--border-2)",
            boxShadow: "var(--shadow-lg)",
            background: "#1f2921",
          }}
        >
          {clips.length === 0 ? (
            <div
              style={{
                position: "absolute",
                inset: 0,
                display: "grid",
                placeItems: "center",
                alignContent: "center",
                gap: 10,
                color: "rgba(255,255,255,.6)",
              }}
            >
              <GI.play width={26} />
              <span
                style={{
                  fontFamily: "var(--mono)",
                  fontSize: 11,
                  textAlign: "center",
                  padding: "0 20px",
                  lineHeight: 1.5,
                }}
              >
                Send a video from Studio
                <br />
                to start the cut
              </span>
            </div>
          ) : (
            <>
              <Plate hue={playingSegment ? playingSegment.hue : 150} radius={0} />
              {playing && <span className="cc-scan" style={{ height: "30%" }} />}
              <div
                style={{
                  position: "absolute",
                  top: 12,
                  left: 12,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 7,
                  padding: "5px 11px",
                  borderRadius: 999,
                  background: "rgba(0,0,0,.42)",
                  backdropFilter: "blur(4px)",
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    background: playing ? "var(--accent-line)" : "rgba(255,255,255,.6)",
                    animation: playing ? "cc-pulse 1s infinite" : "none",
                  }}
                />
                <span style={{ fontFamily: "var(--mono)", fontSize: 10, color: "#fff" }}>
                  {playing
                    ? `playing · Scene ${playingSegment ? playingSegment.scene : 1}`
                    : `final cut · ${total.toFixed(1)}s`}
                </span>
              </div>
              {!playing && (
                <button
                  type="button"
                  onClick={togglePlay}
                  title="Play final cut"
                  style={{
                    position: "absolute",
                    top: "50%",
                    left: "50%",
                    transform: "translate(-50%,-50%)",
                    width: 60,
                    height: 60,
                    borderRadius: "50%",
                    border: "none",
                    background: "rgba(255,255,255,.94)",
                    display: "grid",
                    placeItems: "center",
                    cursor: "pointer",
                    boxShadow: "0 6px 20px -4px rgba(0,0,0,.55)",
                  }}
                >
                  <GI.play width={24} style={{ color: "var(--text)", marginLeft: 4 }} />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* BOTTOM: timeline */}
      <div
        style={{
          flex: "none",
          border: "1px solid var(--border)",
          borderRadius: 14,
          background: "var(--surface)",
          boxShadow: "var(--shadow)",
          padding: 14,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <GI.scissors width={15} style={{ color: "var(--text-2)" }} />
          <span style={{ fontSize: 13, fontWeight: 800, letterSpacing: "-.01em" }}>Timeline</span>
          <span style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--text-3)" }}>
            {clips.length} clip{clips.length === 1 ? "" : "s"} · drag to reorder · trim the ends to cut
          </span>
          <span style={{ marginLeft: "auto", fontFamily: "var(--mono)", fontSize: 11, color: "var(--text-2)" }}>
            {playheadSeconds.toFixed(1)}s / {total.toFixed(1)}s
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "stretch", gap: 12 }}>
          {/* track */}
          <div
            ref={trackRef}
            onPointerDown={scrub}
            style={{
              position: "relative",
              flex: 1,
              minWidth: 0,
              height: 150,
              borderRadius: 10,
              background: "var(--surface-2)",
              border: "1px solid var(--border)",
              overflow: "hidden",
              cursor: clips.length ? "text" : "default",
            }}
          >
            {clips.length === 0 && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "grid",
                  placeItems: "center",
                  fontFamily: "var(--mono)",
                  fontSize: 10.5,
                  color: "var(--text-3)",
                }}
              >
                no clips yet
              </div>
            )}
            {segments.map((segment, segmentIndex) => {
              const over = dragOver === segmentIndex;
              return (
                <div
                  key={segment.id}
                  draggable
                  onDragStart={(event) => {
                    dragId.current = segment.id;
                    event.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnter={() => {
                    setDragOver(segmentIndex);
                    reorder(segmentIndex);
                  }}
                  onDragOver={(event) => event.preventDefault()}
                  onDragEnd={() => {
                    dragId.current = null;
                    setDragOver(null);
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: segment.start * pxPerSecond,
                    width: segment.length * pxPerSecond,
                    padding: "0 2px",
                    boxSizing: "border-box",
                  }}
                >
                  <div
                    style={{
                      position: "relative",
                      height: "100%",
                      borderRadius: 8,
                      overflow: "hidden",
                      border: over ? "1.5px solid var(--accent)" : "1px solid var(--border-2)",
                      boxShadow: over ? "0 0 0 3px var(--accent-soft)" : "none",
                      cursor: "grab",
                    }}
                  >
                    <Plate hue={segment.hue} radius={0} />
                    <div
                      style={{
                        position: "absolute",
                        inset: 0,
                        background:
                          "linear-gradient(180deg, rgba(0,0,0,.28), transparent 40%, transparent 65%, rgba(0,0,0,.34))",
                      }}
                    />
                    <span
                      style={{
                        position: "absolute",
                        top: 6,
                        left: 8,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontFamily: "var(--mono)",
                        fontSize: 9.5,
                        fontWeight: 700,
                        color: "#fff",
                        textShadow: "0 1px 2px rgba(0,0,0,.5)",
                      }}
                    >
                      <GI.grip width={11} style={{ opacity: 0.85 }} /> S{segment.scene}
                    </span>
                    <span
                      style={{
                        position: "absolute",
                        bottom: 6,
                        right: 8,
                        fontFamily: "var(--mono)",
                        fontSize: 9,
                        color: "#fff",
                        textShadow: "0 1px 2px rgba(0,0,0,.5)",
                      }}
                    >
                      {segment.length.toFixed(1)}s
                    </span>
                    {/* trim handles */}
                    <div
                      draggable={false}
                      onDragStart={(event) => event.preventDefault()}
                      onPointerDown={trimDrag(segmentIndex, "in")}
                      title="Trim in"
                      style={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        left: 0,
                        width: 12,
                        cursor: "ew-resize",
                        background: "rgba(255,255,255,.85)",
                        display: "grid",
                        placeItems: "center",
                        zIndex: 3,
                      }}
                    >
                      <span style={{ width: 2, height: 20, borderRadius: 2, background: "var(--accent-strong)" }} />
                    </div>
                    <div
                      draggable={false}
                      onDragStart={(event) => event.preventDefault()}
                      onPointerDown={trimDrag(segmentIndex, "out")}
                      title="Trim out"
                      style={{
                        position: "absolute",
                        top: 0,
                        bottom: 0,
                        right: 0,
                        width: 12,
                        cursor: "ew-resize",
                        background: "rgba(255,255,255,.85)",
                        display: "grid",
                        placeItems: "center",
                        zIndex: 3,
                      }}
                    >
                      <span style={{ width: 2, height: 20, borderRadius: 2, background: "var(--accent-strong)" }} />
                    </div>
                  </div>
                </div>
              );
            })}
            {/* playhead */}
            {clips.length > 0 && (
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  bottom: 0,
                  left: Math.min(playheadSeconds, total) * pxPerSecond,
                  width: 0,
                  zIndex: 5,
                  pointerEvents: "none",
                }}
              >
                <div
                  style={{ position: "absolute", top: -1, bottom: -1, left: -1, width: 2, background: "var(--text)" }}
                />
                <div
                  style={{
                    position: "absolute",
                    top: -6,
                    left: -6,
                    width: 12,
                    height: 9,
                    borderRadius: 3,
                    background: "var(--text)",
                  }}
                />
              </div>
            )}
          </div>

          {/* play button at the end of the timeline */}
          <button
            type="button"
            onClick={togglePlay}
            disabled={!clips.length}
            title="Play final cut"
            style={{
              flex: "none",
              width: 54,
              alignSelf: "stretch",
              borderRadius: 10,
              border: "none",
              background: clips.length ? "var(--accent)" : "var(--surface-2)",
              color: clips.length ? "#fff" : "var(--text-3)",
              display: "grid",
              placeItems: "center",
              cursor: clips.length ? "pointer" : "default",
              boxShadow: clips.length ? "0 2px 10px -3px color-mix(in oklab, var(--accent) 60%, transparent)" : "none",
            }}
          >
            {playing ? <GI.pause width={22} /> : <GI.play width={22} style={{ marginLeft: 2 }} />}
          </button>
        </div>
      </div>
    </main>
  );
}
