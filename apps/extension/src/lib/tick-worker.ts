let timerId: ReturnType<typeof setInterval> | null = null;

self.onmessage = (e: MessageEvent<{ start: boolean; ms?: number }>) => {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
  if (e.data.start && e.data.ms) {
    timerId = setInterval(() => {
      self.postMessage(1);
    }, e.data.ms);
  }
};
