/**
 * A tiny, readable game loop. One function, no framework.
 * - caps delta to avoid huge jumps after tab switches
 * - calls update(dt) then render()
 */

export interface Loop {
  stop(): void;
}

export const startLoop = (opts: {
  update: (dt: number) => void;
  render: () => void;
}): Loop => {
  let raf = 0;
  let last = performance.now();
  let running = true;

  const frame = (now: number) => {
    if (!running) return;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    opts.update(dt);
    opts.render();
    raf = requestAnimationFrame(frame);
  };

  raf = requestAnimationFrame(frame);
  return {
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
  };
};