export const UNDO_SNAPSHOT_BYTES = 32 * 1024 * 1024;
const MAX_STEPS = 45;

// Count UTF-16 backing bytes conservatively. VM string layout and the app's
// current save baseline/cache are not part of this history-only budget.
const size = json => json.length * 2;

export function createUndoHistory(maxBytes = UNDO_SNAPSHOT_BYTES, maxSteps = MAX_STEPS) {
  const past = [];
  const future = [];
  let bytes = 0;
  const removeOldest = list => {
    bytes -= size(list.shift());
  };
  const put = (next, source, other) => {
    source.push(next);
    bytes += size(next);
    while ((bytes > maxBytes || past.length + future.length > maxSteps) && past.length + future.length > 1) {
      // Never evict the newly stored step, even when it alone exceeds budget.
      // The other branch's furthest step is least relevant to the last movement.
      removeOldest(other.length ? other : source);
    }
  };
  return {
    record(snapshot) {
      while (future.length) removeOldest(future);
      put(snapshot, past, future);
    },
    travel(redo, currentSnapshot) {
      const source = redo ? future : past;
      if (!source.length) return null;
      const next = source.pop();
      bytes -= size(next);
      put(currentSnapshot(), redo ? past : future, source);
      return next;
    },
    clear() {
      past.length = 0;
      future.length = 0;
      bytes = 0;
    },
    stats() {
      return { undo: past.length, redo: future.length, bytes };
    },
  };
}
