/* ===== ReelSheel — Studio =====
   LEFT panel  · a chat window: plain conversation on top, then a simple composer
                 (＋ to add reference images → a persistent draggable library, a
                 reel-length dropdown, a clip-count dropdown, and Generate).
   RIGHT panel · the pipeline: Reel editor (timeline + preview), Frame images,
                 Image prompts — all derived from the chosen clip count & length. */
const { Icon: S_Icon, REEL: S_REEL, Media: S_Media } = window;

const MH = 132, MW = Math.round(MH * 9 / 16);  // 9:16 media

/* ---- the storyboard is generated from the chosen number of clips ---- */
const PROMPT_POOL = [
  "Macro detail, shallow focus — golden light catching steam off a fresh cup.",
  "Hold the warm light, widen slightly — the barista's hand reaching for the portafilter.",
  "The motion resolves into the hero pour — milk lands, crema blooms, light flares.",
  "A tighter crop on the cup — foam art curling under steady, practiced hands.",
  "The pour settles; a slow pull-back, warmth spreading across the room.",
  "Patrons drift in — quiet conversation, the clink of cups, the day finding its rhythm.",
];
const END_PROMPT = "Wide calm room, soft end card — \u201cStay a while.\u201d — easing toward the logo.";

function buildFrames(clipCount) {
  const n = clipCount + 1;
  return Array.from({ length: n }, (_, i) => {
    const role = i === 0 ? "Opening" : i === n - 1 ? "Closing" : "Seam";
    const scenes = i === 0 ? [1] : i === n - 1 ? [clipCount] : [i, i + 1];
    const status = i < 2 ? "done" : i === 2 ? "gen" : "queued";
    const seam = i === 0 ? "opens S1" : i === n - 1 ? ("closes S" + clipCount) : ("S" + i + " \u2192 S" + (i + 1));
    return { id: i, label: "F" + i, role, status, scenes, seam };
  });
}
function promptFor(i, n) {
  if (i === n - 1) return END_PROMPT;
  return PROMPT_POOL[Math.min(i, PROMPT_POOL.length - 1)];
}
function buildClips(clipCount, reelSec) {
  const base = reelSec / clipCount;
  return Array.from({ length: clipCount }, (_, i) => ({
    id: i + 1, label: "C" + (i + 1), tag: "F" + i + " \u2192 F" + (i + 1),
    status: i === 0 ? "done" : i === 1 ? "gen" : "queued",
    dur: base,
  }));
}

/* helper: position an item centered at pct, clamping the two ends to the rail edges */
function seamPos(pct, end) {
  if (end === "L") return { left: 0 };
  if (end === "R") return { right: 0 };
  return { left: pct + "%", transform: "translateX(-50%)" };
}

function statusChip(st, big) {
  const cls = st === "done" ? "done" : st === "gen" ? "run" : "queue";
  const inner = st === "done" ? <><span className="dot" style={{ background: "var(--accent)" }} /> ready</>
    : st === "gen" ? <><span className="spin" /> rendering</> : <>queued</>;
  return <span className={"cc-chip " + cls} style={{ fontSize: big ? 9.5 : 8.5, boxShadow: "var(--shadow-sm)", background: "rgba(255,255,255,.94)" }}>{inner}</span>;
}

/* ===== local icons (not in shared set) ===== */
const EIcon = {
  pause: (p) => <svg viewBox="0 0 24 24" fill="currentColor" {...p}><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>,
  play: (p) => <svg viewBox="0 0 24 24" fill="currentColor" {...p}><path d="M7 4l13 8-13 8z" /></svg>,
  plus: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M12 5v14M5 12h14" /></svg>,
  clock: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7.5V12l3 1.8" /></svg>,
  clips: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><rect x="3" y="7" width="12" height="10" rx="1.6" /><path d="M15 10l5-2.2v8.4L15 14" /></svg>,
  chevD: (p) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M6 9l6 6 6-6" /></svg>,
};

const fmtT = (t) => {
  const s = Math.max(0, t);
  return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
};

/* ===== combined Videos + Final video → simple timeline editor ===== */
function VideoEditor({ clipCount, reelSec }) {
  const SRC = React.useMemo(() => buildClips(clipCount, reelSec), [clipCount, reelSec]);
  const TOTAL = reelSec;
  const [clips, setClips] = React.useState(() => SRC.map((c) => ({ in: 0, out: c.dur })));
  const [selected, setSelected] = React.useState(1);
  const [playT, setPlayT] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const trackRef = React.useRef(null);
  const [trackW, setTrackW] = React.useState(820);

  // regenerate clips whenever the reel configuration changes
  React.useEffect(() => {
    setClips(SRC.map((c) => ({ in: 0, out: c.dur })));
    setSelected(1); setPlayT(0); setPlaying(false);
  }, [clipCount, reelSec]);

  React.useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setTrackW(el.clientWidth));
    ro.observe(el);
    setTrackW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // guard against the one render between a config change and the reset effect
  const baseClips = clips.length === SRC.length ? clips : SRC.map((c) => ({ in: 0, out: c.dur }));

  const PXSEC = trackW / TOTAL;
  const edited = baseClips.reduce((a, c) => a + (c.out - c.in), 0);

  let acc = 0;
  const segs = baseClips.map((c, i) => {
    const len = c.out - c.in;
    const seg = { ...SRC[i], i, len, start: acc, x: acc * PXSEC, w: len * PXSEC, in: c.in, out: c.out };
    acc += len;
    return seg;
  });
  const usedW = edited * PXSEC;
  const playSeg = segs.find((s) => playT >= s.start && playT < s.start + s.len) || segs[0];

  const secFromPointer = (clientX) => {
    const r = trackRef.current.getBoundingClientRect();
    return ((clientX - r.left) / r.width) * TOTAL;
  };
  const deltaSec = (dxClient) => {
    const r = trackRef.current.getBoundingClientRect();
    return (dxClient / r.width) * TOTAL;
  };

  const trimDrag = (idx, edge) => (e) => {
    e.preventDefault(); e.stopPropagation();
    setSelected(SRC[idx].id);
    const startX = e.clientX;
    const orig = baseClips[idx];
    document.body.style.userSelect = "none";
    const move = (ev) => {
      const d = deltaSec(ev.clientX - startX);
      setClips((cs) => cs.map((c, i) => {
        if (i !== idx) return c;
        if (edge === "in") return { ...c, in: Math.min(Math.max(0, orig.in + d), c.out - 1) };
        return { ...c, out: Math.max(Math.min(SRC[idx].dur, orig.out + d), c.in + 1) };
      }));
    };
    const up = () => { document.body.style.userSelect = ""; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const scrub = (e) => {
    e.preventDefault();
    const set = (clientX) => setPlayT(Math.min(Math.max(0, secFromPointer(clientX)), edited));
    set(e.clientX);
    document.body.style.userSelect = "none";
    const move = (ev) => set(ev.clientX);
    const up = () => { document.body.style.userSelect = ""; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", border: "1px solid var(--border)", borderRadius: 16, background: "var(--surface)", boxShadow: "var(--shadow)", overflow: "hidden" }}>
      {/* body: timeline (left) + preview monitor (right) */}
      <div style={{ display: "flex", gap: 16, padding: 16 }}>
        {/* ---- preview monitor · self-contained player ---- */}
        <div style={{ order: 2, flex: "none", display: "flex", flexDirection: "column", width: 190, gap: 8 }}>
          <div style={{ height: 18, display: "flex", alignItems: "center", fontFamily: "var(--mono)", fontSize: 10.5, whiteSpace: "nowrap" }}>
            <span style={{ fontWeight: 700, color: "var(--text)" }}>{fmtT(playT)}</span>
            <span style={{ color: "var(--text-3)", marginLeft: 4 }}>/ {fmtT(edited)}</span>
            <button title="Export reel" style={{ marginLeft: "auto", width: 22, height: 18, borderRadius: 5, border: "none", background: "var(--accent)", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer", padding: 0 }}><S_Icon.layers width={12} /></button>
          </div>
          <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", border: "1px solid var(--border-2)", background: "#1f2921", aspectRatio: "9 / 16" }}>
            <div className={"cc-media" + (playSeg.status === "gen" ? " gen" : playSeg.status === "queued" ? " queue" : "")} style={{ position: "absolute", inset: 0, border: "none", borderRadius: 0, display: "grid", placeItems: "center" }}>
              {playSeg.status === "gen" && <span className="cc-scan" />}
              <span className="cc-mlabel" style={{ color: "#fff", opacity: .9 }}>{playSeg.status === "done" ? "preview" : playSeg.status === "gen" ? "rendering…" : "in queue"}</span>
            </div>
            <button onClick={() => setPlaying((p) => !p)} title="Play / pause" style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", width: 50, height: 50, borderRadius: "50%", border: "none", background: "rgba(255,255,255,.92)", color: "var(--text)", display: "grid", placeItems: "center", cursor: "pointer", boxShadow: "0 4px 16px -4px rgba(0,0,0,.55)" }}>
              {playing ? <EIcon.pause width={20} /> : <EIcon.play width={20} style={{ marginLeft: 2 }} />}
            </button>
          </div>
        </div>

        {/* ---- timeline ---- */}
        <div style={{ order: 1, flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {/* ruler */}
          <div style={{ position: "relative", height: 18 }}>
            {segs.map((s) => (
              <span key={"r" + s.id} style={{ position: "absolute", left: s.x, top: 0, fontFamily: "var(--mono)", fontSize: 8.5, color: "var(--text-3)" }}>{fmtT(s.start)}</span>
            ))}
            <span style={{ position: "absolute", left: usedW, top: 0, transform: "translateX(-100%)", fontFamily: "var(--mono)", fontSize: 8.5, color: "var(--text-3)" }}>{fmtT(edited)}</span>
          </div>

          {/* track */}
          <div ref={trackRef} onPointerDown={scrub} style={{ position: "relative", flex: 1, minHeight: 150, borderRadius: 10, background: "var(--surface-2)", border: "1px solid var(--border)", overflow: "hidden", cursor: "text" }}>
            {usedW < trackW - 1 && (
              <div style={{ position: "absolute", top: 0, bottom: 0, left: usedW, right: 0, background: "repeating-linear-gradient(45deg, transparent 0 7px, rgba(31,41,33,.035) 7px 14px)", borderLeft: "1px dashed var(--border-2)", display: "grid", placeItems: "center" }}>
                <span style={{ fontFamily: "var(--mono)", fontSize: 8.5, color: "var(--text-3)" }}>trimmed</span>
              </div>
            )}

            {segs.map((s) => {
              const sel = s.id === selected;
              const tint = s.status === "done" ? "var(--accent-soft)" : s.status === "gen" ? "color-mix(in oklab, var(--accent-soft) 55%, #fff)" : "var(--surface-3)";
              return (
                <div key={s.id} onPointerDown={(e) => { e.stopPropagation(); setSelected(s.id); }}
                  style={{ position: "absolute", top: 0, bottom: 0, left: s.x, width: s.w, background: tint, borderRight: "2px solid var(--surface-2)", boxShadow: sel ? "inset 0 0 0 2px var(--accent)" : "inset 0 0 0 1px var(--border-2)", borderRadius: sel ? 8 : 0, overflow: "hidden", cursor: "pointer" }}>
                  <div style={{ position: "absolute", inset: 0, display: "flex", opacity: .5 }}>
                    {Array.from({ length: Math.max(1, Math.round(s.w / 26)) }).map((_, k) => (
                      <div key={k} style={{ width: 26, flex: "none", borderRight: "1px solid rgba(31,41,33,.06)", background: "repeating-linear-gradient(45deg, var(--surface) 0 5px, var(--surface-2) 5px 10px)" }} />
                    ))}
                  </div>
                  {s.status === "gen" && <span style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg,transparent,color-mix(in oklab,var(--accent) 16%,transparent),transparent)" }} />}
                  <div style={{ position: "absolute", top: 6, left: 8, display: "flex", flexDirection: "column", gap: 2, pointerEvents: "none" }}>
                    <span style={{ fontFamily: "var(--mono)", fontSize: 9.5, fontWeight: 800, color: "var(--text)" }}>{s.label}</span>
                    {s.w > 64 && <span style={{ fontFamily: "var(--mono)", fontSize: 8, color: "var(--text-3)" }}>{s.tag}</span>}
                  </div>
                  <span style={{ position: "absolute", bottom: 6, left: 8, pointerEvents: "none" }}>{statusChip(s.status)}</span>
                  {s.w > 78 && <span style={{ position: "absolute", bottom: 7, right: 10, fontFamily: "var(--mono)", fontSize: 8.5, color: "var(--text-2)", pointerEvents: "none" }}>{s.len.toFixed(1)}s</span>}

                  {/* TRIM HANDLES */}
                  <div onPointerDown={trimDrag(s.i, "in")} title={"In point · " + s.in.toFixed(1) + "s"}
                    style={{ position: "absolute", top: 0, bottom: 0, left: 0, width: 13, cursor: "ew-resize", background: sel ? "var(--accent)" : "color-mix(in oklab, var(--accent) 55%, var(--surface))", display: "grid", placeItems: "center", zIndex: 3 }}>
                    <span style={{ width: 2, height: 22, borderRadius: 2, background: "rgba(255,255,255,.85)", boxShadow: "3px 0 0 rgba(255,255,255,.55), -3px 0 0 rgba(255,255,255,.55)" }} />
                  </div>
                  <div onPointerDown={trimDrag(s.i, "out")} title={"Out point · " + s.out.toFixed(1) + "s"}
                    style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: 13, cursor: "ew-resize", background: sel ? "var(--accent)" : "color-mix(in oklab, var(--accent) 55%, var(--surface))", display: "grid", placeItems: "center", zIndex: 3 }}>
                    <span style={{ width: 2, height: 22, borderRadius: 2, background: "rgba(255,255,255,.85)", boxShadow: "3px 0 0 rgba(255,255,255,.55), -3px 0 0 rgba(255,255,255,.55)" }} />
                  </div>
                </div>
              );
            })}

            {/* playhead */}
            <div style={{ position: "absolute", top: 0, bottom: 0, left: Math.min(playT, edited) * PXSEC, width: 0, zIndex: 5, pointerEvents: "none" }}>
              <div style={{ position: "absolute", top: -1, bottom: -1, left: -1, width: 2, background: "var(--text)" }} />
              <div style={{ position: "absolute", top: -7, left: -6, width: 12, height: 10, borderRadius: 3, background: "var(--text)" }} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ConceptStudio() {
  /* projects rail — collapsible list to the left of the conversation */
  const [projOpen, setProjOpen] = React.useState(true);
  const [activeProj, setActiveProj] = React.useState(0);
  const projects = [
    "Cozy autumn barista",
    "Midnight ramen counter",
    "Coastal sunrise run",
    "Neon arcade nights",
    "Slow morning pour-over",
    "City rain, warm window",
  ];

  /* reel configuration — drives the whole pipeline */
  const [reelLen, setReelLen] = React.useState("30s");
  const [clipCount, setClipCount] = React.useState(4);
  const reelSec = parseInt(reelLen, 10);
  const frames = React.useMemo(() => buildFrames(clipCount), [clipCount]);
  const fp = frames.map((_, i) => (frames.length === 1 ? 0 : (i / (frames.length - 1)) * 100));
  const promptW = (() => { const n = frames.length; if (n <= 1) return 168; const spacing = 930 / (n - 1); return Math.round(Math.max(104, Math.min(168, spacing / 1.5 - 6))); })();

  /* reference library (persistent) + which refs each frame's prompt uses */
  const [library, setLibrary] = React.useState([
    { id: "r1", name: "barista_look.jpg" },
    { id: "r2", name: "shop_interior.png" },
    { id: "r3", name: "warm_grade.png" },
    { id: "r4", name: "cup_detail.jpg" },
  ]);
  const [promptRefs, setPromptRefs] = React.useState({ 0: ["r1", "r3"], 1: ["r1", "r2"], 2: ["r3"], 4: ["r2"] });
  const [dropFrame, setDropFrame] = React.useState(null);
  const dragRefId = React.useRef(null);

  /* per-frame generation state — Play turns the prompt into the image above */
  const [genStatus, setGenStatus] = React.useState({});
  const statusOf = (f) => genStatus[f.id] || f.status;
  const generateFrame = (f) => {
    setGenStatus((s) => ({ ...s, [f.id]: "gen" }));
    setTimeout(() => setGenStatus((s) => ({ ...s, [f.id]: "done" })), 1700);
  };

  const refById = (id) => library.find((r) => r.id === id);
  const hueFor = (id) => { let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  const addToLibrary = () => setLibrary((l) => [...l, { id: "r" + (l.length + 1) + "_" + Date.now().toString().slice(-4), name: "ref_" + String(l.length + 1).padStart(2, "0") + ".png" }]);
  const removeFromLibrary = (id) => setLibrary((l) => l.filter((r) => r.id !== id));
  const assignRef = (fid, rid) => setPromptRefs((m) => ({ ...m, [fid]: (m[fid] || []).includes(rid) ? m[fid] : [...(m[fid] || []), rid] }));
  const removeRef = (fid, rid) => setPromptRefs((m) => ({ ...m, [fid]: (m[fid] || []).filter((x) => x !== rid) }));

  /* a single reference swatch — draggable out of the library, removable */
  const RefSwatch = ({ id, size = 44, draggable = false, onRemove }) => {
    const r = refById(id);
    if (!r) return null;
    const H = hueFor(id);
    return (
      <div title={r.name} draggable={draggable}
        onDragStart={draggable ? (e) => { dragRefId.current = id; e.dataTransfer.setData("text/plain", id); e.dataTransfer.effectAllowed = "copy"; } : undefined}
        onDragEnd={draggable ? () => { dragRefId.current = null; setDropFrame(null); } : undefined}
        style={{ position: "relative", width: size, height: size, flex: "none", borderRadius: 8, border: "1px solid var(--border)", background: "linear-gradient(135deg, hsl(" + H + " 46% 90%), hsl(" + H + " 40% 80%))", boxShadow: "var(--shadow-sm)", cursor: draggable ? "grab" : "default" }}>
        {draggable && <span style={{ position: "absolute", bottom: 2, right: 3, display: "flex", gap: 1.5, opacity: .5 }}>{[0, 1].map((k) => <span key={k} style={{ width: 2, height: 8, borderRadius: 1, background: "rgba(31,41,33,.5)" }} />)}</span>}
        {onRemove && <button onClick={(e) => { e.stopPropagation(); onRemove(); }} style={{ position: "absolute", top: -5, right: -5, width: 15, height: 15, borderRadius: "50%", border: "none", background: "var(--text)", color: "#fff", fontSize: 10, lineHeight: 1, cursor: "pointer", display: "grid", placeItems: "center", padding: 0 }}>×</button>}
      </div>
    );
  };

  /* a small dropdown control (opens upward — it lives at the bottom of the panel) */
  const pill = { display: "flex", alignItems: "center", gap: 6, padding: "7px 10px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--text)", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" };
  const MiniDropdown = ({ icon, value, suffix, options, onChange }) => {
    const [open, setOpen] = React.useState(false);
    return (
      <div style={{ position: "relative", flex: "none" }}>
        <button onClick={() => setOpen((o) => !o)} style={pill}>
          {icon}
          <span style={{ fontWeight: 700 }}>{value}{suffix ? " " + suffix : ""}</span>
          <EIcon.chevD width={12} style={{ color: "var(--text-3)", transform: open ? "rotate(180deg)" : "none", transition: "transform .12s" }} />
        </button>
        {open && (
          <>
            <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 30 }} />
            <div style={{ position: "absolute", bottom: "calc(100% + 6px)", left: 0, zIndex: 31, minWidth: "130%", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "var(--shadow)", padding: 4, display: "flex", flexDirection: "column", gap: 2 }}>
              {options.map((o) => (
                <button key={o} onClick={() => { onChange(o); setOpen(false); }} style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 10px", borderRadius: 7, border: "none", background: String(o) === String(value) ? "var(--accent-soft)" : "transparent", color: String(o) === String(value) ? "var(--accent-strong)" : "var(--text)", fontSize: 12, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", textAlign: "left" }}>{o}{suffix ? " " + suffix : ""}</button>
              ))}
            </div>
          </>
        )}
      </div>
    );
  };

  /* ---------- a 9:16 media frame ---------- */
  const MediaCard = ({ status }) => {
    const stripes = "repeating-linear-gradient(45deg, var(--surface-2) 0 9px, var(--surface-3) 9px 18px)";
    return (
      <div style={{ position: "relative", padding: 4, borderRadius: 13, background: "var(--surface)", boxShadow: "var(--shadow)", border: "1.5px solid var(--border-2)" }}>
        <div style={{ position: "relative", width: MW, aspectRatio: "9 / 16", borderRadius: 11, overflow: "hidden", border: "1px solid var(--border)", display: "grid", placeItems: "center",
          background: status === "done" ? stripes : status === "gen" ? "var(--accent-soft)" : "var(--bg-2)" }}>
          {status === "gen" && <span style={{ width: 26, height: 26, borderRadius: "50%", border: "3px solid color-mix(in oklab, var(--accent) 25%, transparent)", borderTopColor: "var(--accent)", animation: "cc-spin .8s linear infinite" }} />}
        </div>
      </div>
    );
  };

  /* ---------- lane scaffold ---------- */
  const Lane = ({ icon, name, sub, h, children }) => (
    <div style={{ display: "flex", gap: 14 }}>
      <div style={{ width: 96, flex: "none", height: h, display: "flex", flexDirection: "column", justifyContent: "center", gap: 5 }}>
        <div style={{ width: 26, height: 26, borderRadius: 8, background: "var(--surface)", border: "1px solid var(--border)", display: "grid", placeItems: "center", color: "var(--text-2)", boxShadow: "var(--shadow-sm)" }}>{icon}</div>
        <div style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: "-.01em" }}>{name}</div>
        <div className="cc-label" style={{ fontSize: 8 }}>{sub}</div>
      </div>
      <div style={{ flex: 1, position: "relative", height: h }}>{children}</div>
    </div>
  );

  const railEnd = (i, n) => (i === 0 ? "L" : i === n - 1 ? "R" : null);

  /* ---------- clean per-frame columns: image centered above its prompt ---------- */
  const FrameColumns = () => (
    <div style={{ display: "flex", alignItems: "stretch", flex: 1, minHeight: 0 }}>
      {frames.map((f, i) => {
        const refs = promptRefs[f.id] || [];
        const hot = dropFrame === f.id;
        return (
          <React.Fragment key={f.id}>
            {i > 0 && <div aria-hidden style={{ flex: "none", width: 0, alignSelf: "stretch", margin: "0 18px", borderLeft: "1.5px dashed var(--border-2)" }} />}
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 16 }}>
              {/* column tag */}
              <span style={{ fontFamily: "var(--mono)", fontSize: 11, fontWeight: 800, letterSpacing: ".1em", color: "var(--accent-strong)" }}>{f.label}</span>

              {/* frame image — centered on top */}
              <MediaCard status={statusOf(f)} />

              {/* image prompt */}
              <div style={{ width: "100%", flex: 1, borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface)", padding: "11px 12px", display: "flex", flexDirection: "column", gap: 9, boxShadow: "var(--shadow-sm)" }}>
                {/* references used — at the top, inline, drop target */}
                <div
                  onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setDropFrame(f.id); }}
                  onDragLeave={() => setDropFrame((d) => (d === f.id ? null : d))}
                  onDrop={(e) => { e.preventDefault(); const id = dragRefId.current || e.dataTransfer.getData("text/plain"); if (id) assignRef(f.id, id); dragRefId.current = null; setDropFrame(null); }}
                  style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", minHeight: 24, borderRadius: 8, padding: hot ? "4px 5px" : 0, outline: hot ? "1.5px dashed var(--accent)" : "none", background: hot ? "var(--accent-soft)" : "transparent", transition: "background .12s" }}>
                  {refs.map((id) => <RefSwatch key={id} id={id} size={24} onRemove={() => removeRef(f.id, id)} />)}
                  {refs.length === 0 && <span style={{ fontFamily: "var(--mono)", fontSize: 8, color: hot ? "var(--accent-strong)" : "var(--text-3)" }}>{hot ? "drop to add" : "drag references here"}</span>}
                </div>
                <textarea key={f.id + "-" + frames.length} defaultValue={promptFor(i, frames.length)} spellCheck={false} style={{ minHeight: 86, resize: "none", border: "none", outline: "none", background: "transparent", fontFamily: "inherit", fontSize: 11, lineHeight: 1.5, color: "var(--text)", padding: 0 }} />
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button onClick={() => generateFrame(f)} title={statusOf(f) === "done" ? "Regenerate image" : "Generate image"} disabled={statusOf(f) === "gen"}
                    style={{ width: 30, height: 30, flex: "none", borderRadius: "50%", border: "none", background: "var(--accent)", color: "#fff", display: "grid", placeItems: "center", cursor: statusOf(f) === "gen" ? "default" : "pointer", boxShadow: "0 2px 8px -3px color-mix(in oklab, var(--accent) 60%, transparent)" }}>
                    {statusOf(f) === "gen"
                      ? <span style={{ width: 12, height: 12, borderRadius: "50%", border: "2px solid rgba(255,255,255,.45)", borderTopColor: "#fff", animation: "cc-spin .7s linear infinite" }} />
                      : <span style={{ width: 0, height: 0, marginLeft: 2, borderTop: "5px solid transparent", borderBottom: "5px solid transparent", borderLeft: "8px solid #fff" }} />}
                  </button>
                </div>
              </div>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );

  return (
    <div className="cc-art">
      {/* top bar */}
      <header style={{ height: 56, display: "flex", alignItems: "center", gap: 14, padding: "0 20px", borderBottom: "1px solid var(--border)", background: "var(--surface)" }}>
        <div className="cc-mark"><S_Icon.film /></div>
        <span className="cc-wordmark">ReelSheel</span>
      </header>

      <div style={{ display: "flex", height: 844 }}>
        {/* ============ PROJECTS RAIL · collapsible ============ */}
        <aside style={{ width: projOpen ? 224 : 56, flex: "none", borderRight: "1px solid var(--border)", background: "var(--surface)", display: "flex", flexDirection: "column", minHeight: 0, transition: "width .18s ease" }}>
          <div style={{ height: 52, flex: "none", display: "flex", alignItems: "center", gap: 8, padding: projOpen ? "0 10px 0 16px" : 0, justifyContent: projOpen ? "flex-start" : "center", borderBottom: "1px solid var(--border)" }}>
            {projOpen && <span style={{ fontSize: 12.5, fontWeight: 800, letterSpacing: "-.01em", flex: 1 }}>Projects</span>}
            <button onClick={() => setProjOpen((o) => !o)} title={projOpen ? "Collapse" : "Expand"} style={{ width: 30, height: 30, flex: "none", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-2)", color: "var(--text-2)", display: "grid", placeItems: "center", cursor: "pointer" }}>
              <S_Icon.chevR width={15} style={{ transform: projOpen ? "rotate(180deg)" : "none", transition: "transform .18s" }} />
            </button>
          </div>
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: projOpen ? "8px 8px" : "8px 0", display: "flex", flexDirection: "column", gap: 2 }}>
            {projects.map((name, i) => {
              const on = i === activeProj;
              return (
                <button key={name} onClick={() => setActiveProj(i)} title={name}
                  style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", boxSizing: "border-box", padding: projOpen ? "9px 10px" : "9px 0", justifyContent: projOpen ? "flex-start" : "center", borderRadius: 9, border: "none", cursor: "pointer", textAlign: "left",
                    background: on ? "var(--accent-soft)" : "transparent", color: on ? "var(--accent-strong)" : "var(--text-2)" }}>
                  <span style={{ width: 26, height: 26, flex: "none", borderRadius: 7, display: "grid", placeItems: "center", background: on ? "var(--accent)" : "var(--bg-2)", color: on ? "#fff" : "var(--text-3)" }}><S_Icon.film width={14} /></span>
                  {projOpen && <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: on ? 700 : 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>}
                </button>
              );
            })}
          </div>
          {projOpen && (
            <div style={{ flex: "none", padding: 8, borderTop: "1px solid var(--border)" }}>
              <button style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", boxSizing: "border-box", padding: "9px 10px", borderRadius: 9, border: "1px dashed var(--border-2)", background: "var(--surface)", color: "var(--text-2)", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
                <EIcon.plus width={15} /> New project
              </button>
            </div>
          )}
        </aside>

        {/* ============ LEFT PANEL · chat window ============ */}
        <aside style={{ width: 348, flex: "none", borderRight: "1px solid var(--border)", background: "var(--bg-2)", display: "flex", flexDirection: "column", minHeight: 0 }}>
          {/* conversation — plain chat, scrolls */}
          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "16px 16px 12px", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 2 }}>Conversation</div>
            <div className="cc-msg me"><div className="cc-bubble">{S_REEL.prompt}</div></div>
            <div className="cc-msg ai"><div className="cc-bubble">Here's a {reelLen} script — a hook, a build, the payoff, and a soft end card.</div></div>
            <div className="cc-msg me"><div className="cc-bubble">Love it. Make the lighting warmer and keep it unhurried.</div></div>
            <div className="cc-msg ai"><div className="cc-bubble">Done — warmer grade across every shot. The storyboard's on the right; tweak any prompt or drag references onto a frame.</div></div>
          </div>

          {/* composer — add images, set length & clips, generate */}
          <div style={{ padding: 14, borderTop: "1px solid var(--border)", background: "var(--surface)", display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", overflowX: "auto", paddingBottom: 2 }}>
                {library.map((r) => <RefSwatch key={r.id} id={r.id} size={40} draggable onRemove={() => removeFromLibrary(r.id)} />)}
                <button onClick={addToLibrary} title="Add reference image" style={{ width: 40, height: 40, flex: "none", borderRadius: 9, border: "1.5px dashed var(--border-2)", background: "var(--surface)", color: "var(--text-2)", display: "grid", placeItems: "center", cursor: "pointer" }}><EIcon.plus width={16} /></button>
              </div>
              <div style={{ height: 1, background: "var(--border)" }} />
            </div>

            <textarea rows={2} placeholder="Describe the scene you imagine…" spellCheck={false} style={{ width: "100%", boxSizing: "border-box", resize: "none", border: "none", outline: "none", background: "transparent", fontFamily: "inherit", fontSize: 13.5, lineHeight: 1.5, color: "var(--text)" }} />

            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <MiniDropdown icon={<EIcon.clock width={14} style={{ color: "var(--text-2)" }} />} value={reelLen} options={["10s", "15s", "20s", "30s", "45s", "60s"]} onChange={setReelLen} />
              <MiniDropdown icon={<EIcon.clips width={14} style={{ color: "var(--text-2)" }} />} value={clipCount} suffix="clips" options={[2, 3, 4, 5, 6]} onChange={setClipCount} />
              <button title="Generate" style={{ marginLeft: "auto", width: 34, height: 34, flex: "none", borderRadius: "50%", border: "none", background: "var(--accent)", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer", boxShadow: "0 2px 10px -3px color-mix(in oklab, var(--accent) 60%, transparent)" }}>
                <span style={{ width: 0, height: 0, marginLeft: 2, borderTop: "6px solid transparent", borderBottom: "6px solid transparent", borderLeft: "10px solid #fff" }} />
              </button>
            </div>
          </div>
        </aside>

        {/* ============ RIGHT PANEL · the pipeline ============ */}
        <main style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
          <div style={{ flex: 1, minHeight: 0, padding: "20px 26px", display: "flex", flexDirection: "column", gap: 14 }}>
            <VideoEditor clipCount={clipCount} reelSec={reelSec} />
            <div style={{ height: 1, background: "var(--border)" }} />
            <FrameColumns />
          </div>
        </main>
      </div>
    </div>
  );
}

/* ---- scale-to-fit standalone mount ---- */
function StudioApp() {
  const [scale, setScale] = React.useState(1);
  React.useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1440, window.innerHeight / 900));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <div style={{ position: "fixed", inset: 0, background: "#e8e6e1", display: "grid", placeItems: "center", overflow: "hidden" }}>
      <div style={{ width: 1440, height: 900, transform: "scale(" + scale + ")", transformOrigin: "center", boxShadow: "0 30px 80px -20px rgba(31,41,33,.4)", borderRadius: 14, overflow: "hidden" }}>
        <ConceptStudio />
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<StudioApp />);
