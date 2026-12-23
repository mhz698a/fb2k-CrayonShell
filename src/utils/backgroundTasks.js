/**
 * Yield to the browser event loop so WebView2 can paint and process input
 * between batches of host operations.
 */
export function yieldToUi() {
    return new Promise((resolve) => {
        if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
            window.setTimeout(resolve, 0);
            return;
        }
        resolve();
    });
}

/**
 * Schedule non-critical work when the browser is idle. This does not move
 * native SDK calls to a worker; it keeps them out of the immediate UI flow.
 */
export function scheduleBackgroundTask(task, { timeout = 1000 } = {}) {
    if (typeof task !== 'function') return;

    const run = () => {
        Promise.resolve()
            .then(task)
            .catch((error) => {
                console.warn('[BackgroundTask] Deferred task failed.', error);
            });
    };

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(run, { timeout });
        return;
    }

    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
        window.setTimeout(run, 0);
        return;
    }

    Promise.resolve().then(run);
}
