import type { MicVAD } from "@ricky0123/vad-web";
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
  events: ConversationEvents,
) {
  let stream: MediaStream | undefined;
  let microphone: MicVAD | undefined;
  let turn = 0;
  let recording = false;
  let recordedSamples = 0;
  let replyRate: number | null = null;
  const recent: Float32Array[] = [];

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
    if (event.turn !== turn) return;

    switch (event.type) {
      case "audio":
        replyRate = event.sampleRate;
        break;
      case "reply":
        if (event.transcript !== null) {
          history.push({ role: "user", content: event.transcript });
        }
        history.push({ role: "assistant", content: event.reply });
        events.caption(event.reply);
        if (!replyRate) events.error("The tutor's voice is unavailable.");
        break;
      case "error":
        recording = false;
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

  function finishTurn() {
    if (signal.aborted || socket.readyState !== WebSocket.OPEN) return;
    recording = false;
    events.phase("thinking");
    socket.send(JSON.stringify({ type: "finish", turn, history }));
  }

  function sendFrame(frame: Float32Array) {
    if (signal.aborted || !recording || socket.readyState !== WebSocket.OPEN)
      return;
    recordedSamples += frame.length;
    if (recordedSamples > maxTurnSamples) {
      recording = false;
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
      recent.push(frame);
      if (recent.length > leadFrames) recent.shift();
      sendFrame(frame);
    },
    onSpeechRealStart: () => {
      if (signal.aborted || socket.readyState !== WebSocket.OPEN) return;
      turn += 1;
      replyRate = null;
      playback.stop();
      events.caption("");
      events.error("");
      events.phase("hearing");
      socket.send(JSON.stringify({ type: "start", turn }));
      recording = true;
      recordedSamples = 0;
      for (const frame of recent) sendFrame(frame);
    },
    onSpeechEnd: () => {
      if (recording) finishTurn();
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

  if (history.length === 0 && turn === 0) finishTurn();
  else if (turn === 0) events.phase("listening");
}
