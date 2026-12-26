import type { ComponentChildren } from 'preact';
import { useCallback, useMemo, useRef, useState } from 'preact/hooks';
import { AppearanceContext } from '../../ui/components/ThemeToggle.js';

/** The palette belongs to this extension document, independent of game/account settings. */
export function Appearance({ children }: { readonly children: ComponentChildren }) {
    const [light, setLight] = useState(false);
    const current = useRef<ViewTransition | null>(null);
    const toggle = useCallback(() => {
        const apply = () => {
            const next = document.documentElement.dataset.palette !== 'light';
            document.documentElement.dataset.palette = next ? 'light' : 'dark';
            setLight(next);
        };
        current.current?.skipTransition();
        if (!document.startViewTransition || document.hidden || !matchMedia('(prefers-reduced-motion: no-preference)').matches) {
            apply();
            return;
        }
        let change: ViewTransition;
        try {
            change = document.startViewTransition(apply);
        } catch {
            // A closing or inactive browser surface may reject capture synchronously.
            apply();
            return;
        }
        current.current = change;
        // A second press can supersede capture before the first snapshot is ready.
        void change.ready.catch(() => {});
        const clear = () => {
            if (current.current === change) current.current = null;
        };
        void change.finished.then(clear, clear);
    }, []);
    const value = useMemo(() => ({ light, toggle }), [light, toggle]);
    return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}
