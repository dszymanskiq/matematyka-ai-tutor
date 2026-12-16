export function createVoicePlayback(
  context: AudioContext,
  onStart: () => void,
) {
  const sources = new Set<AudioBufferSourceNode>();
  let nextStart = 0;
  let generation = 0;
  let boundary: Promise<void> | undefined;
  let drained: (() => void) | undefined;

  function stop() {
    generation += 1;
    boundary = undefined;
    for (const source of sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    sources.clear();
    nextStart = 0;
    drained?.();
    drained = undefined;
  }

  function play(pcm: ArrayBuffer, sampleRate: number) {
    const data = new DataView(pcm);
    const buffer = context.createBuffer(1, pcm.byteLength / 2, sampleRate);
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) {
      samples[index] = data.getInt16(index * 2, true) / 32768;
    }

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => {
      source.disconnect();
      sources.delete(source);
      if (sources.size === 0) {
        drained?.();
        drained = undefined;
      }
    };

    const starting = sources.size === 0;
    const start = Math.max(
      nextStart,
      context.currentTime + (starting ? 0.04 : 0),
    );
    sources.add(source);
    source.start(start);
    nextStart = start + buffer.duration;
    if (starting) onStart();
  }

  function append(pcm: ArrayBuffer, sampleRate: number) {
    if (!boundary) {
      play(pcm, sampleRate);
      return;
    }
    const current = generation;
    void boundary.then(() => {
      if (generation === current) play(pcm, sampleRate);
    });
  }

  function afterSpeech(action: () => void | Promise<void>) {
    const current = generation;
    // Chunks for the next step wait until this step's board edits have finished.
    boundary = (boundary ?? Promise.resolve()).then(async () => {
      if (generation !== current) return;
      if (sources.size) {
        await new Promise<void>((resolve) => {
          drained = resolve;
        });
      }
      if (generation === current) await action();
    });
  }

  return { append, afterSpeech, stop };
}
