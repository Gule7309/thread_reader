(function (root) {
  'use strict';
  // Adapter-based engine: the same loop runs against the page and synthetic fixtures.
  async function scan(adapter, options = {}) {
    const {delay = 1800, bottomWait = 12000, maxSteps = 5000} = options;
    const passes = structuredClone(options.initialPasses || []);
    for (let number = passes.length + 1; number <= 2; number++) {
      const pass = {number, ids: [], reason: 'running', steps: 0, bottomEvidence: [], uncertainRows: 0};
      passes.push(pass);
      const ids = new Set();
      let stableSince = null, previous = null;
      const capture = async () => {
        const batch = await adapter.capture();
        pass.ids.forEach(id => ids.add(id)); // Include mutation snapshots between steps.
        batch.posts.forEach(p => ids.add(p.id));
        pass.ids = [...ids];
        pass.uncertainRows += batch.uncertain;
        await adapter.save(batch.posts, passes);
      };
      try {
        await adapter.top();
        await adapter.wait(delay);
        if (adapter.position().top > 3) { pass.reason = 'top-not-reached'; await adapter.finish(passes); break; }
        await capture();
        for (; pass.steps < maxSteps; pass.steps++) {
          if (adapter.stopped()) { pass.reason = 'stopped'; break; }
          const error = adapter.error();
          if (error) { pass.reason = error; break; }
          await capture();
          const before = adapter.position();
          await adapter.step(Math.max(1, before.viewport * 0.45));
          await adapter.wait(delay);
          await capture();
          if (adapter.stopped()) { pass.reason = 'stopped'; break; }
          const afterError = adapter.error();
          if (afterError) { pass.reason = afterError; break; }
          const pos = adapter.position();
          const signature = `${pos.top}:${pos.height}:${ids.size}`;
          const bottom = pos.top + pos.viewport >= pos.height - 3;
          if (bottom && signature === previous && !adapter.loading()) {
            stableSince ??= adapter.now();
            if (adapter.now() - stableSince >= bottomWait) {
              pass.bottomEvidence.push({top: pos.top, height: pos.height, viewport: pos.viewport, stableMs: adapter.now() - stableSince, observedCount: ids.size});
              pass.reason = ids.size && !pass.uncertainRows ? 'presumed-bottom' : 'uncertain-bottom';
              break;
            }
          } else stableSince = null;
          previous = signature;
        }
        if (pass.reason === 'running') pass.reason = 'step-limit';
      } catch (error) { pass.reason = error?.code === 'STORAGE' ? 'storage-error' : 'page-error'; }
      await adapter.finish(passes);
      if (pass.reason !== 'presumed-bottom') break;
      // A virtual feed may discard earlier rows permanently. A fresh document is
      // required for the independent second observation, not the historical union.
      if (number === 1 && adapter.restart) { await adapter.restart(passes); break; }
    }
    return passes;
  }
  root.ThreadsScanner = {scan};
  if (typeof module !== 'undefined') module.exports = {scan};
})(globalThis);
