import type { RealTimeVADOptions } from "@ricky0123/vad-web";

export const sampleRate = 16_000;

const defaultVadThresholds = {
  positiveSpeechThreshold: 0.62,
  negativeSpeechThreshold: 0.34,
};

type VadThresholds = typeof defaultVadThresholds;
export type MicrophoneCalibration = VadThresholds & { deviceId: string };

const calibrationKey = "ai-tutor-microphone-calibration";

export const vadOptions = {
  model: "v5",
  baseAssetPath: "/vad/",
  onnxWASMBasePath: "/vad/",
  ...defaultVadThresholds,
  preSpeechPadMs: 0,
  minSpeechMs: 224,
  redemptionMs: 750,
  ortConfig: (ort) => {
    ort.env.wasm.numThreads = 1;
  },
  startOnLoad: false,
} satisfies Partial<RealTimeVADOptions>;

export function savedCalibration(): MicrophoneCalibration | null {
  try {
    const value = JSON.parse(localStorage.getItem(calibrationKey) ?? "null");
    if (
      typeof value?.deviceId === "string" &&
      typeof value.positiveSpeechThreshold === "number" &&
      typeof value.negativeSpeechThreshold === "number" &&
      value.negativeSpeechThreshold > 0 &&
      value.positiveSpeechThreshold > value.negativeSpeechThreshold &&
      value.positiveSpeechThreshold < 1
    ) {
      return value;
    }
  } catch {
    // Voice can still use the defaults when browser storage is unavailable.
  }
  return null;
}

export function saveCalibration(calibration: MicrophoneCalibration) {
  localStorage.setItem(calibrationKey, JSON.stringify(calibration));
}

export function thresholdsFor(stream: MediaStream): VadThresholds {
  const saved = savedCalibration();
  if (!saved || saved.deviceId !== microphoneId(stream))
    return defaultVadThresholds;
  const { positiveSpeechThreshold, negativeSpeechThreshold } = saved;
  return { positiveSpeechThreshold, negativeSpeechThreshold };
}

export function microphoneId(stream: MediaStream) {
  return stream.getAudioTracks()[0]?.getSettings().deviceId ?? "";
}

export async function openMicrophone(signal: AbortSignal) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const stop = () => stream.getTracks().forEach((track) => track.stop());
  if (signal.aborted) stop();
  signal.throwIfAborted();
  signal.addEventListener("abort", stop, { once: true });
  return stream;
}

export function encodePcm(samples: Float32Array): ArrayBuffer {
  const buffer = new ArrayBuffer(samples.length * 2);
  const pcm = new DataView(buffer);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    pcm.setInt16(index * 2, sample * (sample < 0 ? 32768 : 32767), true);
  }
  return buffer;
}

export function voiceSocketUrl() {
  const url = new URL("/tutor/voice", window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url;
}
