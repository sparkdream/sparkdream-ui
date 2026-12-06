/**
 * Runs an effect's body one microtask after the effect fires and returns the
 * cleanup for it.
 *
 * An effect body must not set state synchronously (React's
 * `react-hooks/set-state-in-effect`): it forces a second render straight
 * after the one that just committed. Many effects here start a fetch through
 * a callback that sets its loading state first, or reset state when an input
 * changes. Deferring the body keeps what they do and when the user sees it
 * (a microtask runs before the browser paints) while taking the update out of
 * the effect itself.
 *
 * The body may return its own cleanup, as an effect does. The cleanup
 * returned here cancels a body that has not run yet (when the dependencies
 * change again in the same tick only the latest body runs) and otherwise
 * calls the body's cleanup:
 *
 *   useEffect(() => deferEffect(() => { fetchPosts(); }), [fetchPosts]);
 *
 *   useEffect(() => deferEffect(() => {
 *     let cancelled = false;
 *     setItems([]);
 *     load().then((r) => { if (!cancelled) setItems(r); });
 *     return () => { cancelled = true; };
 *   }), [load]);
 */
export function deferEffect(run: () => void | (() => void)): () => void {
  let live = true;
  let cleanup: void | (() => void);
  void Promise.resolve().then(() => {
    if (live) cleanup = run();
  });
  return () => {
    live = false;
    if (cleanup) cleanup();
  };
}
