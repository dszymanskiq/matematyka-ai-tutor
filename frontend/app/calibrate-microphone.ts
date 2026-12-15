import type { MicVAD } from "@ricky0123/vad-web";
import {
  encodePcm,
  microphoneId,
  openMicrophone,
  sampleRate,
  vadAssets,
  voiceSocketUrl,
  type MicrophoneCalibration,
} from "./microphone";

type CalibrationEvents = {
  phase: (phase: "quiet" | "speak") => void;
  level: (level: number) => void;
  detected: (detected: boolean) => void;
  transcript: (text: string) => void;
  ready: (calibration: MicrophoneCalibration) => void;
  error: (message: string) => void;
};

const quietSamples = 1.5 * sampleRate;
const speechSamples = 4 * sampleRate;
const previewInterval = 1.25 * sampleRate;
const previewWindow = 6 * sampleRate;

function percentile(values: number[], fraction: number) {
  return values.sort((a, b) => a - b)[
    Math.floor((values.length - 1) * fraction)
  ];
}

export async function calibrateMicrophone(
  signal: AbortSignal,
  events: CalibrationEvents,
) {
  if (
    !navigator.mediaDevices?.getUserMedia ||
    typeof AudioContext === "undefined"
  )
    throw new Error("Microphone calibration is unavailable in this browser.");

  const context = new AudioContext();
  const url = voiceSocketUrl();
  url.searchParams.set("mode", "calibration");
  const socket = new WebSocket(url);
  const microphone: { vad?: MicVAD } = {};

  signal.addEventListener(
    "abort",
    () => {
      socket.close();
      void microphone.vad?.destroy().catch(() => undefined);
      void context.close().catch(() => undefined);
    },
    { once: true },
  );
  const connected = new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener(
      "close",
      () => {
        const message = "Could not connect to live transcription.";
        reject(new Error(message));
        if (!signal.aborted) events.error(message);
      },
      { once: true },
    );
  });

  const [input, { MicVAD }] = await Promise.all([
    openMicrophone(signal),
    import("@ricky0123/vad-web"),
    connected,
    context.resume(),
  ]);
  signal.throwIfAborted();

  const quiet: number[] = [];
  const speech: number[] = [];
  const recent: Float32Array[] = [];
  let phase: "quiet" | "speak" | "test" = "quiet";
  let elapsed = 0;
  let buffered = 0;
  let lastPreview = 0;
  let lastSpeech = 0;
  let positiveThreshold = vadAssets.positiveSpeechThreshold;
  let awaitingTranscript = false;

  socket.addEventListener("message", ({ data }) => {
    if (signal.aborted) return;
    awaitingTranscript = false;
    const event: { transcript?: string | null; error?: string } =
      JSON.parse(data);
    if (event.error) events.error(event.error);
    else if (event.transcript) events.transcript(event.transcript);
  });

  const vad = await MicVAD.new({
    ...vadAssets,
    ortConfig: (ort) => {
      ort.env.wasm.numThreads = 1;
    },
    audioContext: context,
    getStream: async () => input,
    startOnLoad: false,
    onSpeechRealStart: () => events.detected(true),
    onSpeechEnd: () => events.detected(false),
    onFrameProcessed: ({ isSpeech }, frame) => {
      if (signal.aborted) return;
      elapsed += frame.length;
      const rms = Math.sqrt(
        frame.reduce((sum, value) => sum + value * value, 0) / frame.length,
      );
      events.level(Math.max(0, Math.min(1, (20 * Math.log10(rms) + 60) / 60)));

      if (phase === "quiet") {
        quiet.push(isSpeech);
        if (elapsed < quietSamples) return;
        phase = "speak";
        events.phase("speak");
      } else if (phase === "speak") {
        speech.push(isSpeech);
        if (elapsed >= quietSamples + speechSamples) {
          const noise = percentile(quiet, 0.9);
          const voice = percentile(speech, 0.75);
          const gap = voice - noise;
          if (voice < 0.3 || gap < 0.2) {
            events.error(
              "Your voice was hard to separate from background noise. Try again in a quieter spot.",
            );
            return;
          }
          phase = "test";
          positiveThreshold = Math.max(
            0.28,
            Math.min(0.88, noise + gap * 0.55),
          );
          const calibration = {
            deviceId: microphoneId(input),
            positiveSpeechThreshold: positiveThreshold,
            negativeSpeechThreshold: Math.max(0.08, noise + gap * 0.25),
          };
          vad.setOptions({
            positiveSpeechThreshold: calibration.positiveSpeechThreshold,
            negativeSpeechThreshold: calibration.negativeSpeechThreshold,
          });
          events.ready(calibration);
        }
      }

      recent.push(frame);
      buffered += frame.length;
      while (buffered > previewWindow) buffered -= recent.shift()!.length;
      if (isSpeech >= (phase === "speak" ? 0.28 : positiveThreshold))
        lastSpeech = elapsed;
      if (
        awaitingTranscript ||
        socket.readyState !== WebSocket.OPEN ||
        buffered < previewInterval ||
        elapsed - lastPreview < previewInterval ||
        elapsed - lastSpeech > sampleRate
      )
        return;

      const audio = new Float32Array(buffered);
      let offset = 0;
      for (const chunk of recent) {
        audio.set(chunk, offset);
        offset += chunk.length;
      }
      awaitingTranscript = true;
      lastPreview = elapsed;
      socket.send(encodePcm(audio));
    },
  });
  if (signal.aborted) {
    await vad.destroy();
    return;
  }
  microphone.vad = vad;
  events.phase("quiet");
  await vad.start();
}
