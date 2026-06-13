/* ===== ReelSheel concepts — shared primitives + mock data ===== */
const { useState } = React;

/* ---------- icons ---------- */
const Icon = {
  film: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/></svg>,
  send: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M5 12h14M13 6l6 6-6 6"/></svg>,
  arrowUp: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M12 19V5M5 12l7-7 7 7"/></svg>,
  check: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M20 6L9 17l-5-5"/></svg>,
  redo: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M21 12a9 9 0 1 1-2.6-6.3M21 4v5h-5"/></svg>,
  edit: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>,
  play: (p) => <svg viewBox="0 0 24 24" fill="currentColor" {...p}><path d="M6 4l14 8-14 8z"/></svg>,
  sparkle: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18"/></svg>,
  link: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M9 12a3 3 0 0 1 3-3h3a3 3 0 0 1 0 6h-1M15 12a3 3 0 0 1-3 3H9a3 3 0 0 1 0-6h1"/></svg>,
  layers: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M12 3l9 5-9 5-9-5 9-5ZM3 13l9 5 9-5"/></svg>,
  chevR: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M9 6l6 6-6 6"/></svg>,
  image: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 16l-5-5-7 7"/></svg>,
  upload: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg>,
};

/* ---------- mock reel content ---------- */
const REEL = {
  prompt: "a day in the life of a cozy autumn coffee shop barista — warm, cinematic, unhurried",
  title: "Cozy Autumn Barista",
  durations: "30s · 9:16 · Nano Banana Pro",
  script: [
    { tag: "HOOK · 0–2s", body: "“Ever notice the little moments everyone walks right past?”" },
    { tag: "BUILD", body: "Open on quiet, golden-lit details — steam, a single gesture, light on the counter — then gradually pick up rhythm as the shop wakes up." },
    { tag: "PAYOFF", body: "Pull back to reveal the full room, now alive with motion and warmth." },
    { tag: "END CARD", body: "“Stay a while.” — soft fade to logo." },
  ],
  scenes: [
    { n: 1, title: "Cold open", desc: "Macro detail that sets the mood — a single quiet gesture, shallow focus, golden light catching steam off the cup.", span: "0–8s" },
    { n: 2, title: "First motion", desc: "Introduce the barista in motion — a hand on the portafilter, a step, the day beginning to move.", span: "8–17s" },
    { n: 3, title: "The peak", desc: "The hero moment — the pour lands, light blooms, the single most shareable frame of the reel.", span: "17–25s" },
    { n: 4, title: "Resolution", desc: "Settle back down — a calm pull-back across the room and a soft end card inviting you to stay.", span: "25–30s" },
  ],
  // frames[i] sits BETWEEN scene i and scene i+1. 5 frames bound 4 scenes.
  frames: [
    { id: 0, kind: "open",  status: "done",   label: "F0 · Opening" },
    { id: 1, kind: "seam",  status: "done",   label: "F1 · Seam" },
    { id: 2, kind: "seam",  status: "gen",    label: "F2 · Seam" },
    { id: 3, kind: "seam",  status: "gen",    label: "F3 · Seam" },
    { id: 4, kind: "close", status: "queued", label: "F4 · Closing" },
  ],
};

/* ---------- status chip ---------- */
function Status({ s, children }) {
  const cls = s === "gen" ? "run" : s === "done" ? "done" : s === "queued" ? "queue" : "";
  const node = s === "gen"
    ? <><span className="spin" /> Generating</>
    : s === "done"
    ? <><span className="dot" /> Ready</>
    : s === "queued"
    ? <>Queued</>
    : children;
  return <span className={"cc-chip " + cls}>{node}</span>;
}

/* ---------- 9:16 media placeholder ---------- */
function Media({ status = "empty", label, tag, w, ratio = 9 / 16, showPlay, style }) {
  const cls = "cc-media" + (status === "gen" ? " gen" : status === "queued" ? " queue" : "");
  return (
    <div className={cls} style={{ width: w, aspectRatio: String(ratio), ...style }}>
      {tag && <span className="cc-frametag">{tag}</span>}
      {status === "gen" && <span className="cc-scan" />}
      {status === "done" && showPlay && <span className="cc-play"><Icon.play /></span>}
      {(status === "done" && !showPlay) ? null : (
        <span className="cc-mlabel">{status === "gen" ? "rendering…" : status === "queued" ? "in queue" : label}</span>
      )}
    </div>
  );
}

/* a tiny generic frame thumb used in dense rows */
function FrameThumb({ f, w = 64 }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}>
      <Media status={f.status} w={w} label={f.kind === "open" ? "opening" : f.kind === "close" ? "closing" : "frame"} />
      <span className="cc-label" style={{ fontSize: 8.5 }}>{f.label}</span>
    </div>
  );
}

Object.assign(window, { Icon, REEL, Status, Media, FrameThumb });
