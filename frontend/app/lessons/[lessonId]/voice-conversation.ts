import type { MicVAD } from "@ricky0123/vad-web";
import {
  captureBoard,
  type BoardImage,
  type LessonBoard,
} from "./board-snapshot";
import {
  isEraseAction,
  prepareDrawing,
  type BoardFrame,
  type DrawingAction,
} from "./tutor-drawing";
import { createVoicePlayback } from "./voice-playback";

export type LessonMessage = {
  role: "user" | "assistant";
  content: string;
};

type HistoryCompact = { through: number; summary: string };

export type LessonTranscript = {
  history: LessonMessage[];
  compact?: HistoryCompact;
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
  progressChanged: () => void;
  disconnected: (error: Error) => void;
};

type TutorEvent =
  | { type: "compact"; compact: HistoryCompact }
  | {
      type: "reply_start";
      turn: number;
      transcript: string | null;
      sampleRate: number | null;
    }
  | {
      type: "reply";
      turn: number;
      step: number;
      reply: string;
      actions?: DrawingAction[];
      drawing_error?: string | null;
    }
  | { type: "step_end"; turn: number }
  | { type: "done"; turn: number }
  | { type: "error"; turn: number; message: string };

const sampleRate = 16_000;
const maxTurnSamples = 24 * sampleRate;
const leadFrames = 18;
const boardIdleMs = 3_000;
const speechConfirmationMs = 1_000;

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
  transcript: LessonTranscript,
  board: LessonBoard,
  events: ConversationEvents,
) {
  const { history } = transcript;
  let stream: MediaStream | undefined;
  let microphone: MicVAD | undefined;
  let turn = 0;
  let speech: "idle" | "recording" | "pending" | "discarding" = "idle";
  let speechConfirmationDeadline = 0;
  let recordedSamples = 0;
  let replyRate: number | null = null;
  const recent: Float32Array[] = [];
  let started = false;
  let sentBoard = board.reviewed;
  let attachedSnapshot: BoardImage | undefined;
  let assistantMessage: LessonMessage | undefined;
  let playingStep = 0;
  let pendingDrawing: Promise<void> | undefined;
  const pendingSteps = new Map<
    number,
    Extract<TutorEvent, { type: "reply" }>
  >();
  let tutorResponding = false;
  let scheduledInput = 0;
  let boardTimer: number | undefined;

  const playback = createVoicePlayback(context, () => events.phase("speaking"));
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
    if (event.type === "compact") {
      const { through } = event.compact;
      if (
        through > (transcript.compact?.through ?? 0) &&
        through <= history.length
      ) {
        transcript.compact = event.compact;
        events.progressChanged();
      }
      return;
    }
    if (event.turn !== turn) return;

    switch (event.type) {
      case "reply_start": {
        replyRate = event.sampleRate;
        const content =
          event.transcript ??
          (attachedSnapshot?.dataUrl ? "I updated the whiteboard." : null);
        if (content !== null) {
          history.push({ role: "user", content });
          events.progressChanged();
        }
        break;
      }
      case "reply":
        if (event.step === playingStep) pendingDrawing = presentStep(event);
        else pendingSteps.set(event.step, event);
        break;
      case "step_end":
        playback.afterSpeech(async () => {
          await pendingDrawing;
          if (signal.aborted || event.turn !== turn) return;
          playingStep += 1;
          const next = pendingSteps.get(playingStep);
          pendingSteps.delete(playingStep);
          pendingDrawing = next ? presentStep(next) : undefined;
        });
        break;
      case "error":
      case "done":
        if (event.type === "error") {
          if (speech === "recording") speech = "discarding";
          else if (speech === "pending") speech = "idle";
        }
        replyRate = null;
        playback.afterSpeech(() => {
          if (event.type === "error") events.error(event.message);
          finishReply();
        });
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
    attachedSnapshot = undefined;
    assistantMessage = undefined;
    playingStep = 0;
    pendingDrawing = undefined;
    pendingSteps.clear();
    tutorResponding = false;
    replyRate = null;
    playback.stop();
    events.caption("");
    events.error("");
    socket.send(
      JSON.stringify({ type: "start", turn, record_audio: recordAudio }),
    );
  }

  function finishReply() {
    attachedSnapshot = undefined;
    events.phase("listening");
    tutorResponding = false;
    scheduleTurn();
  }

  async function presentStep(event: Extract<TutorEvent, { type: "reply" }>) {
    events.caption(event.reply);
    if (!event.actions) return;
    const snapshot = attachedSnapshot;
    if (!assistantMessage) {
      if (
        snapshot?.dataUrl &&
        snapshot.frame.revision > board.reviewed.revision
      ) {
        board.reviewed = {
          revision: snapshot.frame.revision,
          fingerprint: snapshot.fingerprint,
        };
      }
      assistantMessage = { role: "assistant", content: event.reply };
      history.push(assistantMessage);
    } else {
      assistantMessage.content += ` ${event.reply}`;
    }
    events.progressChanged();
    if (event.drawing_error) events.error(event.drawing_error);
    if (event.actions.length && snapshot) {
      await drawReply(event.turn, snapshot.frame, event.actions);
    }
  }

  async function drawReply(
    replyTurn: number,
    frame: BoardFrame,
    actions: DrawingAction[],
  ) {
    const isCurrent = () => !signal.aborted && replyTurn === turn;
    try {
      const drawing = await prepareDrawing({ frame, actions });
      if (!isCurrent() || !board.draw) return;
      board.draw(drawing);
      if (
        actions.some(
          (action) => isEraseAction(action) && action.target !== "tutor",
        )
      ) {
        // Tutor erases change the learner's ink without adding a learner stroke.
        sentBoard = { ...sentBoard, fingerprint: null };
        board.reviewed = { ...board.reviewed, fingerprint: null };
      }
    } catch {
      if (isCurrent()) events.error("Could not draw the tutor's reply.");
    }
  }

  function finishTurn(image?: BoardImage) {
    if (signal.aborted || socket.readyState !== WebSocket.OPEN) return;
    speech = "idle";
    attachedSnapshot = image;
    tutorResponding = true;
    events.phase("thinking");
    socket.send(
      JSON.stringify({
        type: "finish",
        turn,
        history: history.slice(transcript.compact?.through ?? 0),
        compact: transcript.compact,
        board_image: image?.dataUrl ?? undefined,
        board_size:
          image && !image.dataUrl
            ? [image.frame.width, image.frame.height]
            : undefined,
      }),
    );
  }

  async function finishBoardTurn(input: number) {
    if (signal.aborted || input !== scheduledInput || !board.viewport) return;
    const spoken = speech === "pending";
    const image = await captureBoard(
      board,
      spoken ? undefined : sentBoard.fingerprint,
    ).catch(() => null);
    if (
      signal.aborted ||
      input !== scheduledInput ||
      socket.readyState !== WebSocket.OPEN
    )
      return;

    sentBoard = {
      revision: image?.frame.revision ?? board.revision,
      fingerprint: image?.fingerprint ?? sentBoard.fingerprint,
    };
    if (!image) {
      events.error("Could not share the whiteboard.");
      if (spoken) finishTurn();
      return;
    }
    if (!image.dataUrl) {
      if (image.fingerprint === board.reviewed.fingerprint)
        board.reviewed = sentBoard;
      if (!spoken) return;
    }
    if (!spoken) startTurn(false);
    finishTurn(image);
  }

  function scheduleTurn() {
    const input = ++scheduledInput;
    window.clearTimeout(boardTimer);
    if (
      !started ||
      signal.aborted ||
      board.drawing ||
      speech === "recording" ||
      speech === "discarding"
    )
      return;

    // A spoken turn can include a board image from an interrupted reply.
    const spoken = speech === "pending";
    const previous = spoken ? board.reviewed : sentBoard;
    const changed = board.revision > previous.revision;
    if (!spoken && (tutorResponding || !changed)) return;
    const readyAt = Math.max(
      changed ? board.lastStrokeAt + boardIdleMs : 0,
      speechConfirmationDeadline,
    );
    boardTimer = window.setTimeout(
      () => void finishBoardTurn(input),
      Math.max(0, readyAt - performance.now()),
    );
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
      speechConfirmationDeadline = performance.now() + speechConfirmationMs;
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
      speechConfirmationDeadline = 0;
      if (speech === "recording") {
        speech = "pending";
        events.phase("listening");
      } else if (speech === "discarding") {
        speech = "idle";
      }
      scheduleTurn();
    },
    onVADMisfire: () => {
      speechConfirmationDeadline = 0;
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
