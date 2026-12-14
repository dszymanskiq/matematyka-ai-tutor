let prepared: { context: AudioContext; timeout: number } | undefined;

export function prepareLessonAudio() {
  if (typeof AudioContext === "undefined" || prepared) return;

  const context = new AudioContext();
  const timeout = window.setTimeout(() => {
    prepared = undefined;
    void context.close().catch(() => undefined);
  }, 15_000);
  prepared = { context, timeout };
  void context.resume().catch(() => undefined);
}

export function takeLessonAudio() {
  if (!prepared) return new AudioContext();

  const { context, timeout } = prepared;
  prepared = undefined;
  window.clearTimeout(timeout);
  return context;
}
