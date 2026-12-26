import type { ComponentChildren } from 'preact';
import { BrandHeader } from '../components/BrandHeader.js';
import { t, type UiLanguage } from '../i18n.js';

export type PopupPage = 'overview' | 'progress' | 'automation' | 'game' | 'settings' | 'developer';
export interface AppShellProps {
    readonly language: UiLanguage;
    readonly ping: string;
    readonly authenticated: boolean;
    readonly hasEndpoint: boolean;
    readonly helperMode: boolean;
    readonly activePage: PopupPage;
    readonly developerMode: boolean;
    readonly windowMode?: boolean;
    readonly onOpenWindow?: (() => void) | undefined;
    readonly onPageChange: (page: PopupPage) => void;
    readonly children: ComponentChildren;
}

export function AppShell({
    language,
    ping,
    authenticated,
    hasEndpoint,
    helperMode,
    activePage,
    developerMode,
    windowMode = false,
    onOpenWindow,
    onPageChange,
    children,
}: AppShellProps) {
    const pages: readonly (readonly [PopupPage, string])[] = [
        ['overview', t(language, 'nav.overview')],
        ['progress', t(language, 'nav.progress')],
        ...(helperMode ? [] : [['automation', t(language, 'nav.automation')] as const]),
        ['game', t(language, 'nav.game')],
        ['settings', t(language, 'nav.settings')],
        ...(developerMode ? [['developer', t(language, 'nav.developer')] as const] : []),
    ];
    const slot = Math.max(0, pages.findIndex(([page]) => activePage === page));
    const columns = Math.ceil(pages.length / 2);
    return (
        <main class={`v2-shell${windowMode ? ' v2-window-shell' : ''}`} lang={language}>
            <BrandHeader language={language} ping={ping} connected={authenticated} hasEndpoint={hasEndpoint}>
                {onOpenWindow ? (
                    <button
                        type="button"
                        class="v2-header-action"
                        title={t(language, 'header.openWindow')}
                        aria-label={t(language, 'header.openWindow')}
                        onClick={onOpenWindow}
                    >
                        ⧉
                    </button>
                ) : null}
            </BrandHeader>

            <nav class="v2-top-nav" style={{
                '--count': String(pages.length),
                '--slot': String(slot),
                '--compact-count': String(columns),
                '--compact-slot': String(slot % columns),
                '--compact-row': String(Math.floor(slot / columns)),
            }}>
                {pages.map(([page, label]) => (
                    <button key={page} type="button" aria-current={activePage === page ? 'page' : undefined} class={activePage === page ? 'active' : ''} onClick={() => onPageChange(page)}>{label}</button>
                ))}
            </nav>

            {children}
        </main>
    );
}
