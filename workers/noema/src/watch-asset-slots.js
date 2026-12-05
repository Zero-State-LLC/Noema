// Each stage owns its slots and the decoded assets they share. A small idle
// cache avoids reparsing the room when only a public prop or selection changes.
export function assetSlots(onChange, loadModule) {
  const cache = new Map();
  const attached = new Map();
  // Keep a loaded resident on screen until its replacement tier is ready.
  // A change of identity still removes the old model immediately.
  const pending = new Map();
  function cancel(holder) {
    const slot = pending.get(holder);
    if (!slot) return;
    pending.delete(holder);
    slot.entry.refs--;
    trim();
  }
  let closed = false;
  const trim = () => {
    const idle = [...cache].filter(([, entry]) => !entry.refs && entry.done);
    while (idle.length > (closed ? 0 : 3)) {
      const [url, entry] = idle.shift();
      if (entry.asset) entry.module.dispose(entry.asset);
      cache.delete(url);
    }
  };

  function clear(root) {
    const matches = [...attached.keys()].filter(holder => {
      for (let parent = holder; parent; parent = parent.parent) {
        if (parent === root) return true;
      }
      return false;
    });
    for (const holder of matches.reverse()) remove(holder);
  }

  function remove(holder) {
    cancel(holder);
    const slot = attached.get(holder);
    if (!slot) return;
    attached.delete(holder);
    if (slot.visual) {
      clear(slot.visual.root);
      holder.remove(slot.visual.root);
      slot.visual.dispose();
    }
    slot.onReady(null);
    slot.entry.refs--;
    trim();
  }

  return {
    set(holder, url, onReady) {
      if (closed || pending.get(holder)?.url === url) return;
      cancel(holder);
      const current = attached.get(holder);
      if (current?.url === url) return;
      const resident = /^\/assets\/residents\/([^/]+)\/(?:room|inspection)\.glb(?:\?|$)/;
      const id = current?.visual && resident.exec(current.url)?.[1];
      const swap = id && id === resident.exec(url)?.[1];
      if (!swap) remove(holder);
      if (!url) return;
      let entry = cache.get(url);
      if (!entry) {
        entry = { refs: 0, done: false };
        cache.set(url, entry);
        entry.promise = loadModule()
          .then(async module => {
            entry.module = module;
            entry.asset = await module.load(url);
          })
          .catch(() => {})
          .finally(() => { entry.done = true; trim(); });
      }
      entry.refs++;
      const slot = { url, entry, onReady };
      const owners = swap ? pending : attached;
      owners.set(holder, slot);
      entry.promise.then(() => {
        if (!entry.asset || owners.get(holder) !== slot) return;
        try {
          slot.visual = entry.module.instantiate(entry.asset);
        } catch {
          return;
        }
        if (swap) {
          pending.delete(holder);
          remove(holder);
          attached.set(holder, slot);
        }
        holder.add(slot.visual.root);
        slot.onReady(slot.visual);
        onChange();
      });
    },
    clear,
    close() {
      closed = true;
      for (const holder of attached.keys()) remove(holder);
      trim();
    },
  };
}
