export function createVoicePlayback(
  context: AudioContext,
  onStart: () => void,
  onEnd: () => void,
) {
  const sources = new Set<AudioBufferSourceNode>();
  let nextStart = 0;
  let finished = false;

  function stop() {
    for (const source of sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    sources.clear();
    nextStart = 0;
    finished = false;
  }

  function append(pcm: ArrayBuffer, sampleRate: number) {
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
      if (finished && sources.size === 0) onEnd();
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

  function finish() {
    finished = true;
    if (sources.size === 0) onEnd();
  }

  return { append, finish, stop };
}
