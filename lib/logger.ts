/**
 * Structured-JSON logger for ReelSheel (per CLAUDE.md + reference/conventions.md).
 *
 * Every line is a single valid JSON object emitted to the console so it can be parsed
 * by log pipelines and read easily by AI tooling. Event names are snake_case
 * (`frame_generation_started`); contextual fields are merged in alongside the event.
 * Error logs require a `fix_suggestion` so failures are actionable.
 *
 * Never pass secrets or raw env-var values as fields — they would be serialized.
 *
 * @example
 *   logger.info("frame_generation_started", { projectId: "p1", frameIndex: 2 });
 *   // {"level":"info","event":"frame_generation_started","timestamp_utc":"…","projectId":"p1","frameIndex":2}
 *
 *   logger.error("frame_generation_failed", {
 *     projectId: "p1",
 *     fix_suggestion: "Check the fal request status and retry the frame.",
 *   });
 */

/** Arbitrary contextual fields attached to a log line. JSON-serializable values only. */
export type LogFields = Record<string, unknown>;

/** Error log fields must include an actionable remediation hint. */
export type ErrorLogFields = LogFields & { fix_suggestion: string };

type LogLevel = "debug" | "info" | "warn" | "error";

/**
 * Build the JSON-serializable record for one log line.
 *
 * `level`, `event` and `timestamp_utc` are reserved keys written first; caller
 * fields follow. Spreading fields last lets call sites override nothing reserved
 * by accident in practice (reserved keys are set explicitly here, then fields merge,
 * so a colliding field would win — acceptable; reserved names are not used as fields).
 */
function buildLogRecord(level: LogLevel, event: string, fields: LogFields): Record<string, unknown> {
  return {
    level,
    event,
    timestamp_utc: new Date().toISOString(),
    ...fields,
  };
}

/**
 * Serialize and emit one log record to the matching console stream.
 *
 * Uses `console.error` for `warn`/`error` (stderr) and `console.log` otherwise
 * (stdout), so severity routing matches conventional log collectors.
 */
function emit(level: LogLevel, event: string, fields: LogFields): void {
  const line = JSON.stringify(buildLogRecord(level, event, fields));
  if (level === "error" || level === "warn") {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  /** Debug-level structured log. */
  debug(event: string, fields: LogFields = {}): void {
    emit("debug", event, fields);
  },
  /** Info-level structured log. */
  info(event: string, fields: LogFields = {}): void {
    emit("info", event, fields);
  },
  /** Warn-level structured log. */
  warn(event: string, fields: LogFields = {}): void {
    emit("warn", event, fields);
  },
  /** Error-level structured log. Requires `fix_suggestion` for actionable debugging. */
  error(event: string, fields: ErrorLogFields): void {
    emit("error", event, fields);
  },
};
