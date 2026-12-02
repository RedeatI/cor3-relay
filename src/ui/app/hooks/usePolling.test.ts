import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePolling, usePollingLoop } from './usePolling.js';

const hooks = vi.hoisted(() => ({
    refs: [] as { current: unknown }[],
    nextRef: 0,
    effect: vi.fn<(setup: () => void | (() => void), dependencies: readonly unknown[]) => void>(),
}));

vi.mock('preact/hooks', () => ({
    useRef: (value: unknown) => hooks.refs[hooks.nextRef++] ??= { current: value },
    useEffect: hooks.effect,
}));

class VisibilityDocument extends EventTarget {
    visibilityState = 'visible';

    setVisibility(state: 'hidden' | 'visible'): void {
        this.visibilityState = state;
        this.dispatchEvent(new Event('visibilitychange'));
    }
}

let page: VisibilityDocument;
let cleanup: (() => void) | undefined;
let previousDependencies: readonly unknown[] = [];

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((settle) => { resolve = settle; });
    return { promise, resolve };
}

function render(run: () => void): void {
    hooks.nextRef = 0;
    run();
    const [setup, dependencies] = hooks.effect.mock.lastCall!;
    if (dependencies.every((value, index) => Object.is(value, previousDependencies[index]))) return;
    cleanup?.();
    cleanup = setup() || undefined;
    previousDependencies = dependencies;
}

beforeEach(() => {
    vi.useFakeTimers();
    page = new VisibilityDocument();
    vi.stubGlobal('document', page);
});

afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    previousDependencies = [];
    hooks.refs.length = 0;
    hooks.effect.mockClear();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('status polling', () => {
    it('allows one pending read across long delays, visibility changes and effect restarts', async () => {
        const initial = deferred<void>();
        const task = vi.fn<() => Promise<void>>().mockReturnValueOnce(initial.promise).mockResolvedValue(undefined);
        render(() => usePolling(task, 1000));
        await vi.advanceTimersByTimeAsync(5000);
        page.setVisibility('hidden');
        page.setVisibility('visible');
        render(() => usePolling(task, 1000, { enabled: false }));
        render(() => usePolling(task, 1000));
        await vi.advanceTimersByTimeAsync(5000);
        expect(task).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);

        initial.resolve();
        await vi.advanceTimersByTimeAsync(0);
        expect(task).toHaveBeenCalledTimes(2);
        expect(vi.getTimerCount()).toBe(1);
        await vi.advanceTimersByTimeAsync(1000);
        expect(task).toHaveBeenCalledTimes(3);
    });

    it('suspends adaptive reads without a background timer and resumes only once', async () => {
        page.setVisibility('hidden');
        const initial = deferred<number>();
        const task = vi.fn<() => Promise<number>>().mockReturnValueOnce(initial.promise).mockResolvedValue(500);
        render(() => usePollingLoop(task));
        await vi.advanceTimersByTimeAsync(60_000);
        expect(task).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);

        page.setVisibility('visible');
        await vi.advanceTimersByTimeAsync(0);
        page.setVisibility('hidden');
        page.setVisibility('visible');
        await vi.advanceTimersByTimeAsync(0);
        expect(task).toHaveBeenCalledTimes(1);
        initial.resolve(500);
        await vi.advanceTimersByTimeAsync(0);
        expect(vi.getTimerCount()).toBe(1);
        page.setVisibility('hidden');
        expect(vi.getTimerCount()).toBe(0);
        page.setVisibility('visible');
        await vi.advanceTimersByTimeAsync(500);
        expect(task).toHaveBeenCalledTimes(3);
    });

    it('retries a rejected adaptive read and honors a stop result until the loop is enabled again', async () => {
        const task = vi.fn<() => Promise<number | null>>().mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValue(null);
        render(() => usePollingLoop(task));
        await vi.advanceTimersByTimeAsync(59_999);
        expect(task).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(task).toHaveBeenCalledTimes(2);
        expect(vi.getTimerCount()).toBe(0);
        page.setVisibility('hidden');
        page.setVisibility('visible');
        await vi.advanceTimersByTimeAsync(60_000);
        expect(task).toHaveBeenCalledTimes(2);
    });

    it('preserves the delayed start, hidden polling opt-out and latest task closure', async () => {
        page.setVisibility('hidden');
        const initial = vi.fn();
        const latest = vi.fn();
        render(() => usePolling(initial, 1000, { immediate: false, pauseWhenHidden: false }));
        await vi.advanceTimersByTimeAsync(500);
        render(() => usePolling(latest, 1000, { immediate: false, pauseWhenHidden: false }));
        expect(initial).not.toHaveBeenCalled();
        expect(latest).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(500);
        expect(latest).toHaveBeenCalledOnce();
    });
});
