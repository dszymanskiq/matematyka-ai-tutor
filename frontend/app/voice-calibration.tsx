"use client";

import { useEffect, useRef, useState } from "react";
import { calibrateMicrophone } from "./calibrate-microphone";
import buttons from "./home.module.css";
import LessonIcon from "./lessons/[lessonId]/lesson-icon";
import {
  savedCalibration,
  saveCalibration,
  type MicrophoneCalibration,
} from "./microphone";
import styles from "./voice-calibration.module.css";

type Phase = "idle" | "opening" | "quiet" | "speak" | "test";

type CalibrationState =
  | { phase: Exclude<Phase, "test"> }
  | { phase: "test"; calibration: MicrophoneCalibration };

const instructions: Record<Phase, string> = {
  idle: "Tune speech detection for this microphone.",
  opening: "Connecting to your microphone…",
  quiet: "Stay quiet for a moment.",
  speak: "Read a sentence aloud at your normal speaking volume.",
  test: "Try speaking and pausing. Save when the detector follows your voice.",
};

export default function VoiceCalibration() {
  const running = useRef<AbortController | null>(null);
  const [state, setState] = useState<CalibrationState>({ phase: "idle" });
  const { phase } = state;
  const [level, setLevel] = useState(0);
  const [detected, setDetected] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [saved, setSaved] = useState(() => Boolean(savedCalibration()));
  const [error, setError] = useState("");

  useEffect(() => () => running.current?.abort(), []);

  function stop() {
    running.current?.abort();
    running.current = null;
    setState({ phase: "idle" });
    setDetected(false);
    setLevel(0);
  }

  function start() {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setError("");
    setTranscript("");
    setState({ phase: "opening" });

    function fail(message: string) {
      if (controller.signal.aborted) return;
      stop();
      setError(message);
    }

    void calibrateMicrophone(controller.signal, {
      phase: (phase) => setState({ phase }),
      level: setLevel,
      detected: setDetected,
      transcript: setTranscript,
      ready: (calibration) => setState({ phase: "test", calibration }),
      error: fail,
    }).catch((cause: unknown) =>
      fail(
        cause instanceof Error && cause.name === "NotAllowedError"
          ? "Allow microphone access in your browser and try again."
          : cause instanceof Error
            ? cause.message
            : "Could not start microphone calibration.",
      ),
    );
  }

  function apply() {
    if (state.phase !== "test") return;
    try {
      saveCalibration(state.calibration);
      setSaved(true);
      stop();
    } catch {
      setError("Could not save calibration in this browser.");
    }
  }

  return (
    <section className={styles.card} aria-labelledby="voice-calibration-title">
      <div className={styles.header}>
        <span className={styles.icon} aria-hidden="true">
          <LessonIcon name="microphone" />
        </span>
        <div>
          <h3 id="voice-calibration-title">Microphone calibration</h3>
          <p className={styles.hint} role="status">
            {instructions[phase]}
          </p>
        </div>
        {saved && phase === "idle" && (
          <span className={styles.saved}>Saved</span>
        )}
      </div>
      {phase !== "idle" && (
        <div className={styles.monitor}>
          <div className={styles.input}>
            <div className={styles.levelHeader}>
              <span id="calibration-level">Microphone level</span>
              <span className={styles.detection} data-detected={detected}>
                {detected ? "Voice detected" : "Listening"}
              </span>
            </div>
            <meter
              min={0}
              max={1}
              value={level}
              aria-labelledby="calibration-level"
            />
          </div>
          <div className={styles.transcript}>
            <p id="calibration-transcript">Live transcription</p>
            <output
              aria-labelledby="calibration-transcript"
              data-empty={!transcript}
            >
              {transcript || "Your words will appear here."}
            </output>
          </div>
        </div>
      )}
      {error && (
        <p className={buttons.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.actions}>
        {phase === "idle" ? (
          <button type="button" className={buttons.secondary} onClick={start}>
            {saved ? "Calibrate again" : "Start calibration"}
          </button>
        ) : (
          <>
            <button type="button" className={buttons.secondary} onClick={stop}>
              Cancel test
            </button>
            {phase === "test" && (
              <button type="button" className={buttons.primary} onClick={apply}>
                Save calibration
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
