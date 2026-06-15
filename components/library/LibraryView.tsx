"use client";

/**
 * LibraryView — the Library tab: the saved-images rail beside a full-bleed result grid with a
 * floating prompt bar. Ported from cc-imagegen.jsx `LibraryView` (:412–513). Generation is
 * faked (rendering tiles resolve on a stagger). Local state only.
 */

import { LibraryRail } from "@/components/studio/LibraryRail";
import { GI, Plate, nextHue } from "@/components/studio/visuals";
import { type CSSProperties, useEffect, useRef, useState } from "react";

interface AspectOption {
  key: string;
  ratio: number;
}
const ASPECTS: AspectOption[] = [
  { key: "1:1", ratio: 1 },
  { key: "9:16", ratio: 9 / 16 },
  { key: "16:9", ratio: 16 / 9 },
  { key: "4:5", ratio: 4 / 5 },
];

interface GalleryImage {
  id: string;
  hue: number;
  status: "done" | "gen";
  n: number;
}

const pillStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 7,
  padding: "8px 12px",
  borderRadius: 10,
  border: "1px solid var(--border)",
  background: "var(--surface)",
  color: "var(--text)",
  fontSize: 12.5,
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
  whiteSpace: "nowrap",
};

export function LibraryView() {
  const [images, setImages] = useState<GalleryImage[]>(() =>
    Array.from({ length: 8 }, (_, index) => ({
      id: `seed${index}`,
      hue: (150 + index * 17) % 360,
      status: "done",
      n: 8 - index,
    })),
  );
  const [count, setCount] = useState(4);
  const [aspectKey, setAspectKey] = useState("9:16");
  const [aspectOpen, setAspectOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const aspect = ASPECTS.find((option) => option.key === aspectKey) ?? ASPECTS[1];
  const scrollRef = useRef<HTMLDivElement>(null);
  const sequence = useRef(8);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const generate = () => {
    if (busy) return;
    const fresh: GalleryImage[] = Array.from({ length: count }, (_, index) => ({
      id: `g${Date.now()}_${index}`,
      hue: nextHue(),
      status: "gen",
      n: ++sequence.current,
    }));
    setImages((current) => [...fresh, ...current]);
    setBusy(true);
    scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    fresh.forEach((image, index) => {
      const timer = setTimeout(
        () => {
          setImages((current) => current.map((item) => (item.id === image.id ? { ...item, status: "done" } : item)));
          if (index === fresh.length - 1) setBusy(false);
        },
        900 + index * 420,
      );
      timers.current.push(timer);
    });
  };

  return (
    <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
      <LibraryRail open width={300} bg="var(--bg-2)" />
      <main
        style={{
          flex: 1,
          minWidth: 0,
          position: "relative",
          display: "flex",
          flexDirection: "column",
          background: "var(--bg)",
        }}
      >
        <div ref={scrollRef} style={{ position: "absolute", inset: 0, overflowY: "auto", paddingBottom: 188 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 0 }}>
            {images.map((image) => (
              <div
                key={image.id}
                style={{
                  position: "relative",
                  aspectRatio: String(aspect.ratio),
                  overflow: "hidden",
                  background: image.status === "gen" ? "var(--accent-soft)" : "var(--surface)",
                }}
              >
                {image.status === "gen" ? (
                  <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", gap: 10 }}>
                    <span className="cc-scan" />
                    <span
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: "50%",
                        border: "3px solid color-mix(in oklab, var(--accent) 25%, transparent)",
                        borderTopColor: "var(--accent)",
                        animation: "cc-spin .8s linear infinite",
                      }}
                    />
                    <span style={{ fontFamily: "var(--mono)", fontSize: 10, color: "var(--accent-strong)" }}>
                      rendering…
                    </span>
                  </div>
                ) : (
                  <Plate hue={image.hue} radius={0} label={`img ${String(image.n).padStart(2, "0")}`} />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* floating prompt bar */}
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            padding: "0 28px 24px",
            zIndex: 20,
            pointerEvents: "none",
          }}
        >
          <div
            aria-hidden
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              height: 150,
              background:
                "linear-gradient(180deg, transparent, color-mix(in oklab, var(--bg) 78%, transparent) 55%, var(--bg))",
            }}
          />
          <div
            style={{
              position: "relative",
              maxWidth: 1052,
              margin: "0 auto",
              background: "var(--surface)",
              border: "1px solid var(--border-2)",
              borderRadius: 18,
              boxShadow: "var(--shadow-lg)",
              padding: 14,
              pointerEvents: "auto",
            }}
          >
            <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
              <button
                type="button"
                title="Add reference"
                style={{
                  width: 34,
                  height: 34,
                  flex: "none",
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  background: "var(--surface-2)",
                  color: "var(--text-2)",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                }}
              >
                <GI.plus width={17} />
              </button>
              <textarea
                rows={1}
                placeholder="Describe the scene you imagine…"
                spellCheck={false}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) generate();
                }}
                style={{
                  flex: 1,
                  minWidth: 0,
                  resize: "none",
                  border: "none",
                  outline: "none",
                  background: "transparent",
                  fontFamily: "inherit",
                  fontSize: 14.5,
                  lineHeight: 1.5,
                  color: "var(--text)",
                  paddingTop: 7,
                }}
              />
              <button
                type="button"
                onClick={generate}
                disabled={busy}
                style={{
                  flex: "none",
                  alignSelf: "stretch",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "0 22px",
                  borderRadius: 12,
                  border: "none",
                  background: busy ? "color-mix(in oklab, var(--accent) 55%, var(--surface))" : "var(--accent)",
                  color: "#fff",
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: busy ? "default" : "pointer",
                  minHeight: 46,
                  boxShadow: "0 3px 12px -4px color-mix(in oklab, var(--accent) 60%, transparent)",
                }}
              >
                {busy ? (
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: "50%",
                      border: "2px solid rgba(255,255,255,.45)",
                      borderTopColor: "#fff",
                      animation: "cc-spin .7s linear infinite",
                    }}
                  />
                ) : (
                  <GI.sparkle width={16} />
                )}
                {busy ? "Generating…" : "Generate"}
              </button>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                marginTop: 12,
                paddingTop: 12,
                borderTop: "1px solid var(--border)",
              }}
            >
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 7,
                  padding: "7px 12px",
                  borderRadius: 10,
                  background: "var(--surface-2)",
                  border: "1px solid var(--border)",
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: "var(--text)",
                  cursor: "default",
                  flex: "none",
                }}
                title="Model"
              >
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 5,
                    background: "linear-gradient(150deg, var(--accent), var(--accent-strong))",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  <GI.sparkle width={11} style={{ color: "#fff" }} />
                </span>
                Nano Banana Pro
              </span>
              <span style={{ width: 1, height: 22, background: "var(--border)" }} />
              {/* count stepper */}
              <div style={{ ...pillStyle, gap: 0, padding: "4px 6px" }} title="Number of images">
                <button
                  type="button"
                  onClick={() => setCount((value) => Math.max(1, value - 1))}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 7,
                    display: "grid",
                    placeItems: "center",
                    border: "none",
                    background: "transparent",
                    color: "var(--text-2)",
                    cursor: "pointer",
                    fontSize: 16,
                  }}
                >
                  −
                </button>
                <span
                  style={{
                    minWidth: 32,
                    textAlign: "center",
                    fontWeight: 700,
                    fontFamily: "var(--mono)",
                    fontSize: 12.5,
                  }}
                >
                  {count}
                  <span style={{ color: "var(--text-3)" }}>/4</span>
                </span>
                <button
                  type="button"
                  onClick={() => setCount((value) => Math.min(4, value + 1))}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 7,
                    display: "grid",
                    placeItems: "center",
                    border: "none",
                    background: "transparent",
                    color: "var(--text-2)",
                    cursor: "pointer",
                    fontSize: 16,
                  }}
                >
                  +
                </button>
              </div>
              {/* aspect dropdown */}
              <div style={{ position: "relative", flex: "none" }}>
                <button
                  type="button"
                  onClick={() => setAspectOpen((open) => !open)}
                  style={pillStyle}
                  title="Aspect ratio"
                >
                  <span style={{ width: 14, height: 14, display: "grid", placeItems: "center" }}>
                    <span
                      style={{
                        width: aspect.ratio >= 1 ? 14 : 14 * aspect.ratio,
                        height: aspect.ratio >= 1 ? 14 / aspect.ratio : 14,
                        border: "1.7px solid var(--text-2)",
                        borderRadius: 3,
                      }}
                    />
                  </span>
                  <span style={{ fontWeight: 700 }}>{aspectKey}</span>
                  <span
                    style={{
                      color: "var(--text-3)",
                      fontSize: 11,
                      transform: aspectOpen ? "rotate(180deg)" : "none",
                      transition: "transform .12s",
                    }}
                  >
                    ▾
                  </span>
                </button>
                {aspectOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="Close aspect menu"
                      onClick={() => setAspectOpen(false)}
                      style={{
                        position: "fixed",
                        inset: 0,
                        zIndex: 30,
                        background: "transparent",
                        border: "none",
                        cursor: "default",
                      }}
                    />
                    <div
                      style={{
                        position: "absolute",
                        bottom: "calc(100% + 6px)",
                        left: 0,
                        zIndex: 31,
                        minWidth: 150,
                        background: "var(--surface)",
                        border: "1px solid var(--border)",
                        borderRadius: 11,
                        boxShadow: "var(--shadow)",
                        padding: 5,
                        display: "flex",
                        flexDirection: "column",
                        gap: 2,
                      }}
                    >
                      {ASPECTS.map((option) => (
                        <button
                          key={option.key}
                          type="button"
                          onClick={() => {
                            setAspectKey(option.key);
                            setAspectOpen(false);
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 9,
                            padding: "7px 10px",
                            borderRadius: 8,
                            border: "none",
                            textAlign: "left",
                            cursor: "pointer",
                            background: option.key === aspectKey ? "var(--accent-soft)" : "transparent",
                            color: option.key === aspectKey ? "var(--accent-strong)" : "var(--text)",
                            fontSize: 12.5,
                            fontWeight: 600,
                          }}
                        >
                          <span style={{ width: 18, display: "grid", placeItems: "center" }}>
                            <span
                              style={{
                                width: option.ratio >= 1 ? 16 : 16 * option.ratio,
                                height: option.ratio >= 1 ? 16 / option.ratio : 16,
                                border: "1.7px solid currentColor",
                                borderRadius: 3,
                                opacity: 0.7,
                              }}
                            />
                          </span>
                          {option.key}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
