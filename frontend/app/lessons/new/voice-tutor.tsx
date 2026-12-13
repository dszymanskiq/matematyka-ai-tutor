"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { csrfToken } from "../../csrf-token";
import styles from "./voice-tutor.module.css";

type Message = {
  role: "user" | "assistant";
  content: string;
};

type Turn = {
  transcript: string;
  reply: string;
  audio: string | null;
};

const maxRecordingMs = 25_000;
const maxMessageLength = 600;

export default function VoiceTutor() {
  const request = useRef<AbortController | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const recordingTimeout = useRef<number | undefined>(undefined);
  const audio = useRef<HTMLAudioElement>(null);
  const lastMessage = useRef<HTMLLIElement>(null);

  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [phase, setPhase] = useState<
    "idle" | "opening" | "recording" | "waiting"
  >("idle");
  const [error, setError] = useState("");
  const [audioAvailable, setAudioAvailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const player = audio.current;
    request.current = controller;
    return () => {
      controller.abort();
      window.clearTimeout(recordingTimeout.current);
      recorder.current?.stream.getTracks().forEach((track) => track.stop());
      player?.pause();
    };
  }, []);

  useEffect(() => {
    lastMessage.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);

  async function sendTurn(input: string | Blob) {
    const signal = request.current?.signal;
    if (!signal || signal.aborted) return;

    audio.current?.pause();
    setError("");
    setPhase("waiting");

    const body = new FormData();
    body.set("history", JSON.stringify(messages.slice(-8)));
    if (typeof input === "string") {
      body.set("message", input);
    } else {
      body.set("recording", input, "recording");
    }

    try {
      const csrf = await csrfToken(signal);
      const response = await fetch("/api/tutor/turns", {
        method: "POST",
        headers: { Accept: "application/json", "X-XSRF-TOKEN": csrf },
        body,
        signal,
      });

      if (response.status === 401 || response.status === 419) {
        throw new Error("Your session expired. Go back and sign in again.");
      }
      if (response.status === 429) {
        throw new Error("Too many messages. Try again in a minute.");
      }
      if (!response.ok) {
        const problem = await response.json();
        throw new Error(problem.message);
      }

      const turn: Turn = await response.json();
      if (signal.aborted) return;
      setMessages((previous) => [
        ...previous,
        { role: "user", content: turn.transcript },
        { role: "assistant", content: turn.reply },
      ]);
      if (typeof input === "string") setDraft("");

      const player = audio.current;
      setAudioAvailable(Boolean(turn.audio));
      if (player && turn.audio) {
        player.src = `data:audio/wav;base64,${turn.audio}`;
        void player.play().catch(() => undefined);
      }
      if (!turn.audio) setError("Voice playback is unavailable.");
    } catch (cause) {
      if (!signal.aborted) {
        setError(
          cause instanceof Error && cause.message
            ? cause.message
            : "Could not reach the tutor. Try again.",
        );
      }
    } finally {
      if (!signal.aborted) setPhase("idle");
    }
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (phase === "idle" && message) void sendTurn(message);
  }

  function stopRecording() {
    const current = recorder.current;
    if (current?.state === "recording") current.stop();
  }

  async function startRecording() {
    if (phase !== "idle") return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError("Microphone recording is unavailable in this browser.");
      return;
    }

    const signal = request.current?.signal;
    if (!signal || signal.aborted) return;
    audio.current?.pause();
    setError("");
    setPhase("opening");

    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (signal.aborted) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const current = new MediaRecorder(stream, { audioBitsPerSecond: 48_000 });
      const chunks: Blob[] = [];

      function releaseMicrophone() {
        window.clearTimeout(recordingTimeout.current);
        current.stream.getTracks().forEach((track) => track.stop());
        recorder.current = null;
      }

      current.ondataavailable = ({ data }) => {
        if (data.size > 0) chunks.push(data);
      };
      current.onerror = () => {
        current.onstop = null;
        releaseMicrophone();
        if (signal.aborted) return;
        setError("Could not record your message. Try again.");
        setPhase("idle");
      };
      current.onstop = () => {
        releaseMicrophone();
        if (signal.aborted) return;

        if (chunks.length === 0) {
          setError("The recording was empty. Try again.");
          setPhase("idle");
          return;
        }
        void sendTurn(new Blob(chunks, { type: current.mimeType }));
      };

      current.start();
      recorder.current = current;
      recordingTimeout.current = window.setTimeout(
        stopRecording,
        maxRecordingMs,
      );
      setPhase("recording");
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (signal.aborted) return;
      setError(
        "Could not start the microphone. Check your browser permissions.",
      );
      setPhase("idle");
    }
  }

  const recording = phase === "recording";
  const busy = phase !== "idle";

  return (
    <aside className={styles.panel} aria-labelledby="tutor-heading">
      <h2 id="tutor-heading">Tutor chat</h2>
      <ol className={styles.messages} role="log" aria-label="Conversation">
        <li className={styles.message}>
          <span>Tutor</span>
          <p>What would you like to work on today?</p>
        </li>
        {messages.map(({ role, content }, index) => (
          <li
            className={styles.message}
            data-role={role}
            key={index}
            ref={index === messages.length - 1 ? lastMessage : undefined}
          >
            <span>{role === "user" ? "You" : "Tutor"}</span>
            <p>{content}</p>
          </li>
        ))}
      </ol>
      <audio
        ref={audio}
        controls
        hidden={!audioAvailable}
        aria-label="Latest tutor reply"
      />
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <form className={styles.composer} onSubmit={sendMessage}>
        <input
          aria-label="Message"
          maxLength={maxMessageLength}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          disabled={busy}
          placeholder="Type a message"
        />
        <button type="submit" disabled={busy || !draft.trim()}>
          Send
        </button>
      </form>
      <button
        type="button"
        className={styles.microphone}
        aria-pressed={recording}
        disabled={busy && !recording}
        onClick={recording ? stopRecording : startRecording}
      >
        {recording ? "Stop and send" : "Record voice"}
      </button>
      {busy && (
        <p className={styles.status} role="status">
          {recording
            ? "Recording…"
            : phase === "opening"
              ? "Opening microphone…"
              : "Waiting for the tutor…"}
        </p>
      )}
    </aside>
  );
}
