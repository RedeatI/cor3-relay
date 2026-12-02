import { useEffect, useRef } from 'preact/hooks';

/**
 * Visibility-aware polling (H8 phase 7 / M10).
 *
 * Every side-panel polling loop runs through this hook so the timers pause
 * while the panel is hidden and refresh once when it becomes visible again.
 * Tasks are read from a ref: callers do not have to memoise them and a changed
 * closure never restarts the timer.
 */
export interface PollingOptions {
    /** Runs the loop only while true. */
    readonly enabled?: boolean;
    /** Skip work while the document is hidden (default true). */
    readonly pauseWhenHidden?: boolean;
    /** Run the task once when the loop is (re)enabled (default true). */
    readonly immediate?: boolean;
}

export interface PollingLoopOptions {
    readonly enabled?: boolean;
    readonly pauseWhenHidden?: boolean;
}

const POLLING_ERROR_RETRY_MS = 60_000;

export function usePolling(
    task: () => void | Promise<void>,
    intervalMs: number,
    options: PollingOptions = {},
): void {
    const { immediate = true } = options;
    useScheduledPolling(async () => {
        await task();
        return intervalMs;
    }, immediate ? null : intervalMs, intervalMs, options);
}

/**
 * Self-scheduling loop for tasks whose next delay depends on the last result.
 * The task returns the delay before the next run, or `null` to stop.
 */
export function usePollingLoop(
    task: () => number | null | Promise<number | null>,
    options: PollingLoopOptions = {},
): void {
    useScheduledPolling(task, null, POLLING_ERROR_RETRY_MS, options);
}

function useScheduledPolling(
    task: () => number | null | Promise<number | null>,
    initialDelayMs: number | null,
    retryDelayMs: number,
    options: PollingLoopOptions,
): void {
    const { enabled = true, pauseWhenHidden = true } = options;
    const taskRef = useRef(task);
    taskRef.current = task;
    const inFlight = useRef<Promise<number | null> | null>(null);

    useEffect(() => {
        if (!enabled) return;
        const visibility = pauseWhenHidden && typeof document !== 'undefined' ? document : null;
        const hidden = () => visibility?.visibilityState === 'hidden';
        let running = false;
        let stopped = false;
        let disposed = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        function clearTimer(): void {
            if (timer !== null) clearTimeout(timer);
            timer = null;
        }
        function schedule(delayMs: number): void {
            if (disposed || stopped || hidden()) return;
            clearTimer();
            timer = setTimeout(() => {
                timer = null;
                void tick();
            }, delayMs);
        }
        async function tick(): Promise<void> {
            if (disposed || stopped || running || hidden()) return;
            running = true;
            let delay: number | null = retryDelayMs;
            try {
                // A request can outlive an effect when the page or cadence changes.
                await inFlight.current?.catch(() => undefined);
                if (disposed || hidden()) return;
                const request = Promise.resolve().then(() => taskRef.current());
                inFlight.current = request;
                try {
                    delay = await request;
                } finally {
                    inFlight.current = null;
                }
            } catch {
                // Unexpected request failures should leave the poll eligible to retry.
            } finally {
                running = false;
            }
            if (delay === null) stopped = true;
            else schedule(delay);
        }
        const onVisibilityChange = () => {
            clearTimer();
            if (!hidden()) void tick();
        };
        visibility?.addEventListener('visibilitychange', onVisibilityChange);
        if (initialDelayMs === null) void tick();
        else schedule(initialDelayMs);
        return () => {
            disposed = true;
            clearTimer();
            visibility?.removeEventListener('visibilitychange', onVisibilityChange);
        };
    }, [enabled, initialDelayMs, pauseWhenHidden, retryDelayMs]);
}
