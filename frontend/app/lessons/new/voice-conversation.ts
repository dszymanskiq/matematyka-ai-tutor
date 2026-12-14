import type { MicVAD } from "@ricky0123/vad-web";
import { csrfToken } from "../../csrf-token";

export type LessonMessage = {
  role: "user" | "assistant";
  content: string;
};

type SpokenReply = { reply: string; audio: string | null };
type Turn = SpokenReply & { transcript: string };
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
};

const sampleRate = 16_000;
const maxTurnSamples = 24 * sampleRate;

async function readReply<T>(response: Response): Promise<T> {
  if (response.status === 401 || response.status === 419) {
    throw new Error("Your session expired. Go back and sign in again.");
  }
  if (response.status === 429) {
    throw new Error("Too many turns. Try again in a minute.");
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new Error(problem?.message ?? "Could not reach the tutor.");
  }
  return response.json();
}

export async function connectVoice(
  context: AudioContext,
  signal: AbortSignal,
  history: LessonMessage[],
  events: ConversationEvents,
) {
  let stream: MediaStream | undefined;
  let microphone: MicVAD | undefined;
  let playback: AudioBufferSourceNode | undefined;
  let pending: AbortController | undefined;

  function interrupt() {
    pending?.abort();
    pending = undefined;
    if (playback) {
      playback.onended = null;
      playback.stop();
      playback = undefined;
    }
  }

  signal.addEventListener(
    "abort",
    () => {
      interrupt();
      stream?.getTracks().forEach((track) => track.stop());
      void microphone?.destroy().catch(() => undefined);
      void context.close().catch(() => undefined);
    },
    { once: true },
  );

  async function play(reply: SpokenReply, request: AbortController) {
    if (request.signal.aborted) return;
    events.caption(reply.reply);
    if (!reply.audio) {
      events.error("The tutor's voice is unavailable.");
      events.phase("listening");
      return;
    }

    const bytes = Uint8Array.from(atob(reply.audio), (byte) =>
      byte.charCodeAt(0),
    );
    const buffer = await context.decodeAudioData(bytes.buffer);
    if (request.signal.aborted) return;

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => {
      playback = undefined;
      events.phase("listening");
    };
    playback = source;
    source.start();
    events.phase("speaking");
  }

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

  const [input, { MicVAD, utils }, csrf, greeting] = await Promise.all([
    openMicrophone(),
    import("@ricky0123/vad-web"),
    csrfToken(signal),
    history.length === 0
      ? fetch("/api/tutor/greeting", {
          headers: { Accept: "application/json" },
          signal,
        }).then(readReply<SpokenReply>)
      : null,
  ]);
  signal.throwIfAborted();
  if (context.state !== "running") {
    events.phase("audio-blocked");
    await context.resume();
    signal.throwIfAborted();
    events.phase("opening");
  }

  async function sendTurn(samples: Float32Array) {
    if (signal.aborted) return;
    if (samples.length > maxTurnSamples) {
      events.error("That turn was too long. Try a shorter explanation.");
      events.phase("listening");
      return;
    }

    const request = new AbortController();
    pending = request;
    events.phase("thinking");

    const body = new FormData();
    const recording = utils.encodeWAV(samples, 1, sampleRate, 1, 16);
    body.set(
      "recording",
      new Blob([recording], { type: "audio/wav" }),
      "turn.wav",
    );
    body.set("history", JSON.stringify(history));

    try {
      const response = await fetch("/api/tutor/turns", {
        method: "POST",
        headers: { Accept: "application/json", "X-XSRF-TOKEN": csrf },
        body,
        signal: request.signal,
      });
      const reply = await readReply<Turn>(response);
      if (request.signal.aborted) return;

      history.push(
        { role: "user", content: reply.transcript },
        { role: "assistant", content: reply.reply },
      );
      await play(reply, request);
    } catch (error) {
      if (request.signal.aborted) return;
      events.error(
        error instanceof Error ? error.message : "Could not reach the tutor.",
      );
      events.phase("listening");
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  const opening = new AbortController();
  pending = opening;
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
    preSpeechPadMs: 300,
    minSpeechMs: 224,
    redemptionMs: 750,
    onSpeechRealStart: () => {
      if (signal.aborted) return;
      interrupt();
      events.caption("");
      events.error("");
      events.phase("hearing");
    },
    onSpeechEnd: sendTurn,
  });

  signal.throwIfAborted();
  try {
    await vad.start();
  } finally {
    if (signal.aborted) void vad.destroy().catch(() => undefined);
    else microphone = vad;
  }
  signal.throwIfAborted();

  if (opening.signal.aborted) return;
  if (greeting) {
    history.push({ role: "assistant", content: greeting.reply });
    await play(greeting, opening);
  } else {
    events.phase("listening");
  }
  if (pending === opening) pending = undefined;
}
