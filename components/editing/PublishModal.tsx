"use client";

/**
 * PublishModal — the "publish everywhere at once" sheet. Ported from cc-imagegen.jsx
 * `PublishModal` + `PLATFORMS` (:683–760): a video preview, IG/TikTok/YouTube caption tabs
 * (each editable), a "Publish to all" action, and a "Published" success state. Mock only.
 */

import type { EditClip } from "@/components/editing/types";
import { GI, Plate } from "@/components/studio/visuals";
import { useState } from "react";

interface Platform {
  key: string;
  name: string;
  color: string;
  caption: string;
}

const PLATFORMS: Platform[] = [
  {
    key: "ig",
    name: "Instagram",
    color: "#C13584",
    caption: "☕ A slow autumn morning, one cup at a time.\n\n#coffee #barista #cozyvibes #reels #latteart",
  },
  {
    key: "tt",
    name: "TikTok",
    color: "#00B8C2",
    caption: "POV: the calmest 30 seconds of your day ☕✨\n\n#coffeetok #fyp #cozy #barista #morningroutine",
  },
  {
    key: "yt",
    name: "YouTube",
    color: "#CC2A2A",
    caption: "A Day in the Life of a Cozy Autumn Barista — warm, unhurried, and made for slow mornings. #Shorts",
  },
];

interface PublishModalProps {
  clip: Pick<EditClip, "hue">;
  onClose: () => void;
}

export function PublishModal({ clip, onClose }: PublishModalProps) {
  const [tab, setTab] = useState("ig");
  const [captions, setCaptions] = useState<Record<string, string>>(() =>
    Object.fromEntries(PLATFORMS.map((platform) => [platform.key, platform.caption])),
  );
  const [done, setDone] = useState(false);
  const active = PLATFORMS.find((platform) => platform.key === tab) ?? PLATFORMS[0];

  return (
    <div
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 80,
        background: "rgba(31,41,33,.42)",
        backdropFilter: "blur(4px)",
        display: "grid",
        placeItems: "center",
        padding: 24,
      }}
    >
      <div
        style={{
          width: 880,
          maxWidth: "100%",
          background: "var(--surface)",
          borderRadius: 20,
          boxShadow: "var(--shadow-lg)",
          overflow: "hidden",
        }}
      >
        {done ? (
          <div
            style={{ padding: "48px 40px", display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}
          >
            <span
              style={{
                width: 64,
                height: 64,
                borderRadius: "50%",
                background: "var(--accent-soft)",
                color: "var(--accent-strong)",
                display: "grid",
                placeItems: "center",
              }}
            >
              <GI.check width={32} />
            </span>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-.01em" }}>Published</div>
              <div style={{ fontSize: 13.5, color: "var(--text-2)", marginTop: 4 }}>
                Your reel and captions are live on all three platforms.
              </div>
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              {PLATFORMS.map((platform) => (
                <span
                  key={platform.key}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 7,
                    padding: "7px 13px",
                    borderRadius: 10,
                    background: "var(--surface-2)",
                    border: "1px solid var(--border)",
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: platform.color }} />{" "}
                  {platform.name} <GI.check width={13} style={{ color: "var(--accent-strong)" }} />
                </span>
              ))}
            </div>
            <button type="button" onClick={onClose} className="cc-btn primary" style={{ marginTop: 6 }}>
              Done
            </button>
          </div>
        ) : (
          <>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: "18px 20px",
                borderBottom: "1px solid var(--border)",
              }}
            >
              <div>
                <div style={{ fontSize: 16, fontWeight: 800, letterSpacing: "-.01em" }}>Publish reel</div>
                <div style={{ fontSize: 12.5, color: "var(--text-2)" }}>
                  Posts to Instagram, TikTok &amp; YouTube — all at once.
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                title="Close"
                style={{
                  marginLeft: "auto",
                  width: 30,
                  height: 30,
                  borderRadius: 9,
                  border: "1px solid var(--border)",
                  background: "var(--surface)",
                  color: "var(--text-2)",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                  fontSize: 17,
                }}
              >
                ×
              </button>
            </div>
            <div style={{ display: "flex", gap: 22, padding: 22 }}>
              <div style={{ flex: "none", width: 236 }}>
                <div
                  style={{
                    position: "relative",
                    aspectRatio: "9 / 16",
                    borderRadius: 14,
                    overflow: "hidden",
                    border: "1px solid var(--border-2)",
                    boxShadow: "var(--shadow)",
                  }}
                >
                  <Plate hue={clip.hue} radius={0} />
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
                  <span
                    style={{
                      position: "absolute",
                      bottom: 10,
                      left: 10,
                      fontFamily: "var(--mono)",
                      fontSize: 9.5,
                      color: "#fff",
                      textShadow: "0 1px 3px rgba(0,0,0,.4)",
                    }}
                  >
                    final cut · 9:16
                  </span>
                </div>
              </div>
              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", gap: 8 }}>
                  {PLATFORMS.map((platform) => {
                    const on = platform.key === tab;
                    return (
                      <button
                        key={platform.key}
                        type="button"
                        onClick={() => setTab(platform.key)}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "9px 14px",
                          borderRadius: 10,
                          border: on ? "1px solid var(--accent)" : "1px solid var(--border)",
                          background: on ? "var(--accent-soft)" : "var(--surface)",
                          color: on ? "var(--accent-strong)" : "var(--text)",
                          fontSize: 13,
                          fontWeight: 700,
                          cursor: "pointer",
                          fontFamily: "inherit",
                        }}
                      >
                        <span style={{ width: 9, height: 9, borderRadius: "50%", background: platform.color }} />{" "}
                        {platform.name}
                      </button>
                    );
                  })}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 7, flex: 1 }}>
                  <span className="cc-label">{active.name} caption</span>
                  <textarea
                    value={captions[tab]}
                    onChange={(event) => setCaptions((current) => ({ ...current, [tab]: event.target.value }))}
                    spellCheck={false}
                    style={{
                      flex: 1,
                      minHeight: 168,
                      resize: "none",
                      borderRadius: 12,
                      border: "1px solid var(--border)",
                      background: "var(--surface-2)",
                      padding: "12px 14px",
                      fontFamily: "inherit",
                      fontSize: 13.5,
                      lineHeight: 1.55,
                      color: "var(--text)",
                      outline: "none",
                    }}
                  />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontFamily: "var(--mono)", fontSize: 10.5, color: "var(--text-3)" }}>
                    Posting to Instagram · TikTok · YouTube
                  </span>
                  <button
                    type="button"
                    onClick={() => setDone(true)}
                    className="cc-btn primary"
                    style={{ marginLeft: "auto", height: 40, padding: "0 22px", fontSize: 14 }}
                  >
                    <GI.send width={15} /> Publish to all
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
