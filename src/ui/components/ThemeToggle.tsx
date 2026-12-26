import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import { useT } from '../i18n-context.js';

interface Appearance {
    readonly light: boolean;
    readonly toggle: () => void;
}

export const AppearanceContext = createContext<Appearance | null>(null);

export function ThemeToggle() {
    const appearance = useContext(AppearanceContext);
    const tr = useT();
    if (!appearance) return null;
    const label = tr('Light theme');
    return (
        <button
            type="button"
            class="v2-theme-toggle"
            aria-label={label}
            aria-pressed={appearance.light}
            title={appearance.light ? tr('Switch to dark theme') : tr('Switch to light theme')}
            onClick={appearance.toggle}
        >
            <svg width="17" height="17" viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" stroke-width="1.5" />
                <path d="M10 2.5a7.5 7.5 0 1 0 0 15z" fill="currentColor" />
            </svg>
        </button>
    );
}
