import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsV1Schema } from '../../contracts/storage.js';
import { CONTENT_SETTINGS_KEY } from './settings.js';
import { startQol } from './qol.js';

function fixture(read: () => Promise<Record<string, unknown>>) {
    const styles = new Map<string, { id: string; textContent: string }>();
    const removeBackground = vi.fn();
    vi.stubGlobal('document', {
        getElementById: (id: string) => styles.get(id) ?? null,
        createElement: () => {
            const element = { id: '', textContent: '', remove: () => styles.delete(element.id) };
            return element;
        },
        head: { appendChild: (element: { id: string; textContent: string }) => styles.set(element.id, element) },
        documentElement: {},
        querySelector: () => ({ remove: removeBackground }),
        querySelectorAll: () => [],
    });
    vi.stubGlobal('MutationObserver', class {
        observe() {}
        disconnect() {}
    });
    vi.stubGlobal('window', { setTimeout: vi.fn() });
    type Listener = (changes: Record<string, { newValue: unknown }>, area: string) => void;
    let listener: Listener | undefined;
    vi.stubGlobal('chrome', {
        storage: {
            local: { get: read },
            onChanged: { addListener: (next: Listener) => { listener = next; } },
        },
    });
    return {
        styles,
        removeBackground,
        setBackground(disableBackground: boolean) {
            listener?.(record(disableBackground), 'local');
        },
    };
}

function settingsEnvelope(disableBackground: boolean) {
    return { data: settingsV1Schema.parse({ disableBackground }) };
}

function record(disableBackground: boolean) {
    return { [CONTENT_SETTINGS_KEY]: { newValue: settingsEnvelope(disableBackground) } };
}

describe('content appearance settings', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('hides and restores the background with a stylesheet while preserving page elements', async () => {
        const view = fixture(async () => ({ [CONTENT_SETTINGS_KEY]: settingsEnvelope(false) }));
        await startQol();

        view.setBackground(true);
        expect(view.styles.get('cor3-helper-background-hidden')?.textContent).toContain('#app-background');
        expect(view.removeBackground).not.toHaveBeenCalled();

        view.setBackground(false);
        expect(view.styles.has('cor3-helper-background-hidden')).toBe(false);
    });

    it('preserves a setting written before the initial read resolves', async () => {
        let resolve!: (value: Record<string, unknown>) => void;
        const initialRead = new Promise<Record<string, unknown>>((complete) => { resolve = complete; });
        const view = fixture(() => initialRead);
        const loading = startQol();

        view.setBackground(true);
        resolve({ [CONTENT_SETTINGS_KEY]: settingsEnvelope(false) });
        await loading;

        expect(view.styles.has('cor3-helper-background-hidden')).toBe(true);
    });
});
