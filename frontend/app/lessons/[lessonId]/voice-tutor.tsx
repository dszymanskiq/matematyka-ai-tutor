"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { takeLessonAudio } from "../../lesson-audio";
import type { LessonBoard } from "./board-snapshot";
import LessonIcon from "./lesson-icon";
import {
  connectVoice,
  type LessonTranscript,
  type VoicePhase,
} from "./voice-conversation";
import styles from "./voice-tutor.module.css";

type Phase = "off" | VoicePhase;

const labels: Record<Phase, string> = {
  off: "Microphone off",
  opening: "Connecting…",
  "audio-blocked": "Sound paused",
  listening: "Listening",
  hearing: "You're speaking",
  thinking: "Tutor is thinking",
  speaking: "Tutor is speaking",
};

export default function VoiceTutor({
  children,
  board,
  transcript,
  onProgressChange,
}: {
  children: ReactNode;
  board: RefObject<LessonBoard>;
  transcript: RefObject<LessonTranscript>;
  onProgressChange: () => void;
}) {
  const session = useRef<{
    controller: AbortController;
    context: AudioContext;
  } | null>(null);
  const [phase, setPhase] = useState<Phase>("opening");
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");

  const start = useCallback(() => {
    if (session.current) return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof AudioContext === "undefined"
    ) {
      setPhase("off");
      setError("Voice is unavailable in this browser.");
      return;
    }

    const controller = new AbortController();
    const context = takeLessonAudio();
    void context.resume().catch(() => undefined);
    session.current = { controller, context };
    setPhase("opening");
    setError("");

    function connectionFailed(cause: unknown) {
      if (controller.signal.aborted) return;
      controller.abort();
      session.current = null;
      setPhase("off");
      setError(
        cause instanceof Error && cause.name === "NotAllowedError"
          ? "Allow microphone access in your browser."
          : cause instanceof Error
            ? cause.message
            : "Could not connect to the tutor.",
      );
    }

    void connectVoice(
      context,
      controller.signal,
      transcript.current,
      board.current,
      {
        phase: setPhase,
        caption: setCaption,
        error: setError,
        progressChanged: onProgressChange,
        disconnected: connectionFailed,
      },
    ).catch(connectionFailed);
  }, [board, transcript, onProgressChange]);

  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) start();
    });
    return () => {
      mounted = false;
      session.current?.controller.abort();
      session.current = null;
    };
  }, [start]);

  function toggleMicrophone() {
    const current = session.current;
    if (!current) {
      start();
    } else if (phase === "audio-blocked") {
      void current.context.resume().catch(() => undefined);
    } else {
      current.controller.abort();
      session.current = null;
      setPhase("off");
      setCaption("");
      setError("");
    }
  }

  const microphoneLabel =
    phase === "audio-blocked"
      ? "Enable sound"
      : phase === "off"
        ? "Turn microphone on"
        : "Turn microphone off";

  return (
    <>
      <div className={styles.identity}>
        <h1>AI Tutor</h1>
        <p className={styles.status} data-phase={phase} role="status">
          <span aria-hidden="true" />
          {labels[phase]}
        </p>
      </div>
      {children}
      <p className={styles.caption} aria-live="polite">
        {phase === "audio-blocked"
          ? "Select the microphone to enable sound."
          : [caption, error].filter(Boolean).join(" ")}
      </p>
      <button
        type="button"
        className={styles.microphone}
        aria-label={microphoneLabel}
        title={microphoneLabel}
        data-phase={phase}
        onClick={toggleMicrophone}
      >
        <LessonIcon name={phase === "off" ? "microphoneOff" : "microphone"} />
      </button>
    </>
  );
}
