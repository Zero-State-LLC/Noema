// Sample only continuous animation. Never count a paused tab or an on-demand
// repaint as a slow frame. Keep the DOM overlay at native CSS resolution.
export function roomResolution(dpr) {
  const ceiling = Math.min(dpr || 1, 2);
  const floor = Math.min(ceiling, ceiling > 1 ? 1 : 0.75);
  let ratio = ceiling, slow = 0, fast = 0, misses = 0, prior = null, changed = -Infinity;
  const stalls = [];
  function clearWindow() {
    slow = fast = misses = 0;
    stalls.length = 0;
  }
  return {
    get ratio() { return ratio; },
    reset() { prior = null; clearWindow(); },
    sample(now) {
      const gap = prior === null ? 0 : now - prior;
      prior = now;
      if (gap <= 0 || gap > 2000 || now - changed < 2000) {
        clearWindow();
        return false;
      }
      // Leave 30 Hz devices alone. Require sustained headroom to restore
      // detail, so a single expensive asset upload never resizes the canvas.
      slow = gap > 40 ? slow + 1 : 0;
      if (gap <= 36) fast++;
      else if (++misses > 4) fast = misses = 0;
      // A compositor can return a quick callback between long stalls.
      // Three severe stalls in five intervals warrant a larger step.
      if (gap >= 200) stalls.push(0);
      for (let i = 0; i < stalls.length; i++) stalls[i]++;
      if (stalls[0] > 5) stalls.shift();
      const next = stalls.length >= 3 ? Math.max(floor, ratio - 0.5)
        : slow >= 8 ? Math.max(floor, ratio - 0.25)
        : fast >= 120 ? Math.min(ceiling, ratio + 0.25) : ratio;
      if (next === ratio) return false;
      ratio = next;
      changed = now;
      clearWindow();
      return true;
    },
  };
}
