"use client";

import { useEffect, useRef, useState } from "react";
import { connectVoice, type VoicePhase } from "./voice-conversation";
import styles from "./voice-tutor.module.css";

type Phase = "off" | "opening" | VoicePhase;

const labels: Record<Phase, string> = {
  off: "Microphone off",
  opening: "Starting voice…",
  listening: "Listening",
  hearing: "You're speaking",
  thinking: "Tutor is thinking",
  speaking: "Tutor is speaking",
};

export default function VoiceTutor() {
  const session = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<Phase>("off");
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");

  useEffect(() => () => session.current?.abort(), []);

  function stop() {
    session.current?.abort();
    session.current = null;
    setPhase("off");
    setCaption("");
    setError("");
  }

  function start() {
    const controller = new AbortController();
    session.current = controller;
    setPhase("opening");
    setError("");

    void connectVoice(controller.signal, {
      phase: setPhase,
      caption: setCaption,
      error: setError,
    }).catch((cause) => {
      if (controller.signal.aborted) return;
      stop();
      setError(
        cause instanceof Error && cause.name === "NotAllowedError"
          ? "Allow microphone access to start the conversation."
          : cause instanceof Error
            ? cause.message
            : "Could not start the conversation.",
      );
    });
  }

  const active = phase !== "off";

  return (
    <footer className={styles.controls} aria-label="Voice conversation">
      <p className={styles.status} data-phase={phase} role="status">
        <span aria-hidden="true" />
        {labels[phase]}
      </p>
      <p className={styles.caption} aria-live="polite">
        {error || caption}
      </p>
      <button type="button" onClick={active ? stop : start}>
        {active ? "End conversation" : "Start conversation"}
      </button>
    </footer>
  );
}
