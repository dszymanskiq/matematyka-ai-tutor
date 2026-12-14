import type { MicVAD } from "@ricky0123/vad-web";
import { captureBoard, type LessonBoard } from "./board-snapshot";
import { createVoicePlayback } from "./voice-playback";

export type LessonMessage = {
  role: "user" | "assistant";
  content: string;
};

export type VoicePhase =
  | "opening"
  | "audio-blocked"
  | "listening"
  | "hearing"
  | "thinking"
  | "speaking";

type ConversationEvents = {
  phase: (phase: VoicePhase) => void;
  caption: (caption: string) => void;
  error: (error: string) => void;
  disconnected: (error: Error) => void;
};

type TutorEvent =
  | { type: "ready"; boardVision: boolean }
  | { type: "audio"; turn: number; sampleRate: number }
  | {
      type: "reply";
      turn: number;
      transcript: string | null;
      reply: string;
    }
  | { type: "done"; turn: number }
  | { type: "error"; turn: number; message: string };

const sampleRate = 16_000;
const maxTurnSamples = 24 * sampleRate;
const leadFrames = 18;
const boardIdleMs = 3_000;

function encodePcm(samples: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(samples.length * 2);
  const pcm = new DataView(buffer);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    pcm.setInt16(index * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }
  return buffer;
}

export async function connectVoice(
  context: AudioContext,
  signal: AbortSignal,
  history: LessonMessage[],
  board: LessonBoard,
  events: ConversationEvents,
) {
  let stream: MediaStream | undefined;
  let microphone: MicVAD | undefined;
  let turn = 0;
  let speech: "idle" | "recording" | "pending" | "discarding" = "idle";
  let speechDetected = false;
  let recordedSamples = 0;
  let replyRate: number | null = null;
  const recent: Float32Array[] = [];
  let started = false;
  let boardVision = false;
  let sentBoardRevision = board.reviewedRevision;
  let attachedBoardRevision = 0;
  let scheduledInput = 0;
  let boardTimer: number | undefined;
  let snapshot: { revision: number; image: Promise<string | null> } | undefined;

  const playback = createVoicePlayback(
    context,
    () => events.phase("speaking"),
    () => events.phase("listening"),
  );
  const url = new URL("/tutor/voice", window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url);
  socket.binaryType = "arraybuffer";

  const connected = new Promise<void>((resolve, reject) => {
    let opened = false;
    socket.addEventListener(
      "open",
      () => {
        opened = true;
        resolve();
      },
      { once: true },
    );
    socket.addEventListener(
      "close",
      (event) => {
        const error = new Error(
          event.reason || "Could not connect to the tutor.",
        );
        if (!opened) reject(error);
        else if (!signal.aborted) events.disconnected(error);
      },
      { once: true },
    );
  });

  signal.addEventListener(
    "abort",
    () => {
      window.clearTimeout(boardTimer);
      if (board.onChange === scheduleTurn) board.onChange = undefined;
      socket.close();
      playback.stop();
      stream?.getTracks().forEach((track) => track.stop());
      void microphone?.destroy().catch(() => undefined);
      void context.close().catch(() => undefined);
    },
    { once: true },
  );

  socket.addEventListener("message", ({ data }) => {
    if (signal.aborted) return;

    if (data instanceof ArrayBuffer) {
      if (replyRate && data.byteLength) playback.append(data, replyRate);
      return;
    }

    const event: TutorEvent = JSON.parse(data);
    if (event.type === "ready") {
      boardVision = event.boardVision;
      scheduleTurn();
      return;
    }
    if (event.turn !== turn) return;

    switch (event.type) {
      case "audio":
        replyRate = event.sampleRate;
        break;
      case "reply":
        if (event.transcript !== null) {
          history.push({ role: "user", content: event.transcript });
        } else if (attachedBoardRevision) {
          history.push({ role: "user", content: "I updated the whiteboard." });
        }
        board.reviewedRevision = Math.max(
          board.reviewedRevision,
          attachedBoardRevision,
        );
        history.push({ role: "assistant", content: event.reply });
        events.caption(event.reply);
        if (!replyRate) events.error("The tutor's voice is unavailable.");
        break;
      case "error":
        if (speech === "recording") speech = "discarding";
        else if (speech === "pending") speech = "idle";
        replyRate = null;
        playback.stop();
        events.error(event.message);
        events.phase("listening");
        break;
      case "done":
        replyRate = null;
        playback.finish();
        break;
    }
  });

  async function openMicrophone() {
    const input = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    if (signal.aborted) input.getTracks().forEach((track) => track.stop());
    signal.throwIfAborted();
    stream = input;
    return input;
  }

  const [input, { MicVAD }] = await Promise.all([
    openMicrophone(),
    import("@ricky0123/vad-web"),
    connected,
  ]);
  signal.throwIfAborted();
  if (context.state !== "running") {
    events.phase("audio-blocked");
    await context.resume();
    signal.throwIfAborted();
    events.phase("opening");
  }

  function startTurn(recordAudio: boolean) {
    turn += 1;
    attachedBoardRevision = 0;
    replyRate = null;
    playback.stop();
    events.caption("");
    events.error("");
    socket.send(
      JSON.stringify({ type: "start", turn, record_audio: recordAudio }),
    );
  }

  function finishTurn(boardImage?: string) {
    if (signal.aborted || socket.readyState !== WebSocket.OPEN) return;
    speech = "idle";
    events.phase("thinking");
    socket.send(
      JSON.stringify({
        type: "finish",
        turn,
        history,
        board_image: boardImage,
      }),
    );
  }

  async function finishBoardTurn(input: number, revision: number) {
    if (signal.aborted || input !== scheduledInput || !board.canvas) return;
    if (snapshot?.revision !== revision) {
      snapshot = {
        revision,
        image: captureBoard(board.canvas).catch(() => null),
      };
    }
    const image = await snapshot.image;
    if (
      signal.aborted ||
      input !== scheduledInput ||
      socket.readyState !== WebSocket.OPEN
    )
      return;

    sentBoardRevision = revision;
    if (!image) {
      snapshot = undefined;
      events.error("Could not share the whiteboard.");
      if (speech === "pending") finishTurn();
      return;
    }
    if (speech !== "pending") startTurn(false);
    attachedBoardRevision = revision;
    finishTurn(image);
  }

  function scheduleTurn() {
    const input = ++scheduledInput;
    window.clearTimeout(boardTimer);
    if (
      !started ||
      signal.aborted ||
      speech === "recording" ||
      speech === "discarding"
    )
      return;
    if (boardVision && (board.drawing || speechDetected)) return;

    // A spoken turn can include a board image from an interrupted reply.
    const previousRevision =
      speech === "pending" ? board.reviewedRevision : sentBoardRevision;
    const revision = board.revision;
    if (boardVision && revision > previousRevision) {
      const delay = Math.max(
        0,
        board.lastStrokeAt + boardIdleMs - performance.now(),
      );
      boardTimer = window.setTimeout(
        () => void finishBoardTurn(input, revision),
        delay,
      );
    } else if (speech === "pending") {
      finishTurn();
    }
  }

  function sendFrame(frame: Float32Array) {
    if (
      signal.aborted ||
      speech !== "recording" ||
      socket.readyState !== WebSocket.OPEN
    )
      return;
    recordedSamples += frame.length;
    if (recordedSamples > maxTurnSamples) {
      speech = "discarding";
      socket.send(JSON.stringify({ type: "cancel", turn }));
      events.error("That turn was too long. Try a shorter explanation.");
      events.phase("listening");
      return;
    }
    socket.send(encodePcm(frame));
  }

  const vad = await MicVAD.new({
    model: "v5",
    baseAssetPath: "/vad/",
    onnxWASMBasePath: "/vad/",
    ortConfig: (ort) => {
      ort.env.wasm.numThreads = 1;
    },
    audioContext: context,
    getStream: async () => input,
    startOnLoad: false,
    positiveSpeechThreshold: 0.62,
    negativeSpeechThreshold: 0.34,
    // The recent buffer already supplies the audio before speech starts.
    preSpeechPadMs: 0,
    minSpeechMs: 224,
    redemptionMs: 750,
    onFrameProcessed: (_probabilities, frame) => {
      if (signal.aborted) return;
      if (speech === "recording") sendFrame(frame);
      else {
        recent.push(frame);
        if (recent.length > leadFrames) recent.shift();
      }
    },
    onSpeechStart: () => {
      speechDetected = true;
      scheduleTurn();
    },
    onSpeechRealStart: () => {
      if (signal.aborted || socket.readyState !== WebSocket.OPEN) return;
      if (speech !== "pending") {
        startTurn(true);
        recordedSamples = 0;
      }
      speech = "recording";
      scheduleTurn();
      events.phase("hearing");
      for (const frame of recent) sendFrame(frame);
      recent.length = 0;
    },
    onSpeechEnd: () => {
      speechDetected = false;
      if (speech === "recording") {
        speech = "pending";
        events.phase("listening");
      } else if (speech === "discarding") {
        speech = "idle";
      }
      scheduleTurn();
    },
    onVADMisfire: () => {
      speechDetected = false;
      scheduleTurn();
    },
  });

  try {
    signal.throwIfAborted();
    await vad.start();
  } finally {
    if (signal.aborted) void vad.destroy().catch(() => undefined);
    else microphone = vad;
  }
  signal.throwIfAborted();

  started = true;
  board.onChange = scheduleTurn;
  if (history.length === 0 && turn === 0) finishTurn();
  else if (turn === 0) events.phase("listening");
  scheduleTurn();
}
