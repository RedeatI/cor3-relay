import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Fold } from './Fold.js';

const hooks = vi.hoisted(() => ({
    animations: vi.fn<() => { finished: Promise<void> }[]>(),
    layout: vi.fn<(setup: () => void | (() => void)) => void>(),
    setPresent: vi.fn<(present: boolean) => void>(),
}));

// Model an already mounted panel. An open -> closed render starts its exit.
vi.mock('preact/hooks', () => ({
    useRef: () => ({ current: { getAnimations: hooks.animations } }),
    useState: () => [true, hooks.setPresent],
    useLayoutEffect: hooks.layout,
}));

function close(...finished: Promise<void>[]) {
    hooks.animations.mockReturnValue(finished.map((promise) => ({ finished: promise })));
    Fold({ open: false, children: 'panel' });
    return hooks.layout.mock.lastCall![0]();
}

beforeEach(() => { vi.clearAllMocks(); });

describe('fold lifecycle', () => {
    it('removes closed content immediately when motion is reduced', () => {
        close();
        expect(hooks.setPresent).toHaveBeenCalledWith(false);
    });

    it('waits for the full exit even if another transition is cancelled', async () => {
        let finish!: () => void;
        const height = new Promise<void>((resolve) => { finish = resolve; });
        const fade = Promise.reject(new Error('cancelled'));
        close(height, fade);
        await Promise.allSettled([fade]);
        expect(hooks.setPresent).not.toHaveBeenCalled();
        finish();
        await Promise.allSettled([height, fade]);
        expect(hooks.setPresent).toHaveBeenCalledWith(false);
    });

    it('never removes a reopened panel after an obsolete exit finishes', async () => {
        const height = Promise.resolve();
        const cleanup = close(height);
        cleanup?.();
        await Promise.allSettled([height]);
        expect(hooks.setPresent).not.toHaveBeenCalled();
    });
});
