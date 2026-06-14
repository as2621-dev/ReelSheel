"use client";

import { type FormEvent, useState } from "react";
import { Button, ButtonStyles } from "@/components/ui/Button";
import { logger } from "@/lib/logger";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/** Status of the magic-link request form, driving the inline feedback message. */
type RequestStatus = "idle" | "sending" | "sent" | "error";

/**
 * `/login` — email magic-link request screen.
 *
 * Single-user auth (reference/integrations.md): the user enters their email, we call
 * `signInWithOtp` with an `emailRedirectTo` pointing at `/auth/callback`, and Supabase mails
 * a magic link. Completing that link establishes the session and redirects to `/studio`.
 *
 * Styled on-theme with the ReelSheel tokens (reference/design-language.md): warm backdrop,
 * white card, the green `.cc-mark` wordmark, and the ported `<Button variant="primary">`.
 */
export default function LoginPage(): React.JSX.Element {
  const [emailAddress, setEmailAddress] = useState("");
  const [requestStatus, setRequestStatus] = useState<RequestStatus>("idle");
  const [feedbackMessage, setFeedbackMessage] = useState("");

  async function handleMagicLinkRequest(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setRequestStatus("sending");
    setFeedbackMessage("");

    const supabaseBrowserClient = createSupabaseBrowserClient();
    const emailRedirectTo = `${window.location.origin}/auth/callback`;

    const { error } = await supabaseBrowserClient.auth.signInWithOtp({
      email: emailAddress,
      options: { emailRedirectTo },
    });

    if (error) {
      logger.error("magic_link_request_failed", {
        error_message: error.message,
        fix_suggestion: "Verify the email is valid and the Supabase auth service is reachable.",
      });
      setRequestStatus("error");
      setFeedbackMessage(error.message);
      return;
    }

    logger.info("magic_link_request_sent", {});
    setRequestStatus("sent");
    setFeedbackMessage(`Check ${emailAddress} for your sign-in link.`);
  }

  const isSending = requestStatus === "sending";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "var(--bg)",
        display: "grid",
        placeItems: "center",
        padding: 24,
      }}
    >
      <ButtonStyles />
      <div
        style={{
          width: 380,
          maxWidth: "100%",
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "var(--r)",
          boxShadow: "var(--shadow)",
          padding: 28,
          display: "flex",
          flexDirection: "column",
          gap: 18,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            aria-hidden
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              background: "linear-gradient(135deg, var(--accent), var(--accent-strong))",
            }}
          />
          <span style={{ fontSize: 17, fontWeight: 800, letterSpacing: "-0.02em", color: "var(--text)" }}>
            ReelSheel
          </span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <h1 style={{ fontSize: 18, fontWeight: 700, color: "var(--text)" }}>Sign in</h1>
          <p style={{ fontSize: 13.5, lineHeight: 1.55, color: "var(--text-2)" }}>
            Enter your email and we&apos;ll send you a magic link.
          </p>
        </div>

        <form onSubmit={handleMagicLinkRequest} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <input
            type="email"
            required
            value={emailAddress}
            onChange={(event) => setEmailAddress(event.target.value)}
            placeholder="you@example.com"
            disabled={isSending}
            autoComplete="email"
            style={{
              fontFamily: "inherit",
              fontSize: 13.5,
              padding: "10px 12px",
              borderRadius: "var(--r-sm)",
              border: "1px solid var(--border-2)",
              background: "var(--surface-2)",
              color: "var(--text)",
              outline: "none",
            }}
          />
          <Button type="submit" variant="primary" disabled={isSending}>
            {isSending ? "Sending…" : "Send magic link"}
          </Button>
        </form>

        {feedbackMessage ? (
          <output
            style={{
              fontSize: 12.5,
              lineHeight: 1.5,
              color: requestStatus === "error" ? "var(--danger)" : "var(--accent-strong)",
            }}
          >
            {feedbackMessage}
          </output>
        ) : null}
      </div>
    </div>
  );
}
