import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/**
 * Keep an exiting panel visible only while its own transition is running.
 * Closing removes it from the tab order immediately. A quick reversal cancels
 * the old cleanup, preserving the same subtree, scroll position and inputs.
 */
export function Fold({ open, children }: { readonly open: boolean; readonly children: ComponentChildren }) {
    const element = useRef<HTMLDivElement>(null);
    const [present, setPresent] = useState(open);
    useLayoutEffect(() => {
        if (open) {
            setPresent(true);
            return;
        }
        if (!present) return;
        const effects = element.current?.getAnimations?.() ?? [];
        if (!effects.length) {
            setPresent(false);
            return;
        }
        let reversed = false;
        void Promise.allSettled(effects.map((effect) => effect.finished)).then(() => {
            if (!reversed) setPresent(false);
        });
        return () => { reversed = true; };
    }, [open, present]);
    return (
        <div ref={element} class="v2-fold" inert={!open} aria-hidden={!open}>
            <div class="v2-fold-content">{open || present ? children : null}</div>
        </div>
    );
}
