// portal#2818: a Vite full reload under a mounted fixture, caught at its source.
//
// A cold `cacheDir` can discover a dependency while the harness page is already importing (an
// excluded package's own imports are not seen by the entry scan). Vite then re-optimises and
// sends the client a `full-reload`. A page served by `route.fulfill` runs no Vite client until a
// module pulls one in, so it need not navigate: it can keep running on old and new chunks at once
// and fail with an unrelated-looking error (Svelte's `lifecycle_outside_component`). A
// `framenavigated` count cannot see that. The server's own `full-reload` message can.

export class ViteReloadError extends Error {
  name = 'ViteReloadError';
}

/**
 * Record every full reload `server` sends to its client environment.
 * Call it before `server.listen()`, then `mark()` before a leg and `explain(mark, label, failure)`
 * after it, on success and on failure.
 *
 * @param {import('vite').ViteDevServer} server
 */
export function watchViteReloads(server) {
  const hot = server.environments.client.hot;
  const send = hot.send;
  let reloads = 0;
  hot.send = function (...args) {
    if (args[0]?.type === 'full-reload') reloads += 1;
    return send.apply(this, args);
  };
  return {
    mark: () => reloads,
    /**
     * What the leg should throw. With no reload since `mark`, `failure` unchanged (`undefined` for a
     * leg that passed). With one, a `ViteReloadError` naming it, with `failure` kept as its cause:
     * whatever else went wrong under a reload is its symptom.
     */
    explain(mark, label, failure) {
      const count = reloads - mark;
      if (count === 0 || failure instanceof ViteReloadError) return failure;
      return new ViteReloadError(
        `${label}: Vite sent ${count} full reload(s) under the mounted fixture, so this leg proves nothing. ` +
          'The usual cause is a late dependency re-optimisation: find the "[vite] new dependencies optimized: …" ' +
          "line above and add that dependency to the script's optimizeDeps.include.",
        failure === undefined ? undefined : { cause: failure },
      );
    },
  };
}
