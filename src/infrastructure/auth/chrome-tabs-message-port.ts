import type { TabMessagePort } from './chrome-tab-auth-adapter.js';

import { encodeTabRequest, tabResponseSchema } from '../../contracts/tab.js';

const GAME_ORIGINS = ['https://cor3.gg', 'https://os.cor3.gg'] as const;

export function isGameContentUrl(value: string | undefined): boolean {
    if (!value) return false;
    try {
        const url = new URL(value);
        return !url.username && !url.password && GAME_ORIGINS.some((origin) => origin === url.origin);
    } catch {
        return false;
    }
}

export class ChromeTabsMessagePort implements TabMessagePort {
    private preferredTabId: number | null = null;
    private preferredRevision = 0;

    setPreferredTabId(tabId: number | null): void {
        if (this.preferredTabId !== tabId) {
            this.preferredTabId = tabId;
            this.preferredRevision += 1;
        }
    }

    getPreferredTabId(): number | null {
        return this.preferredTabId;
    }

    async findCor3Tab(): Promise<number | null> {
        const revision = this.preferredRevision;
        return new Promise((resolve) => {
            chrome.tabs.query({ url: GAME_ORIGINS.map((origin) => origin + '/*') }, (tabs) => {
                if (chrome.runtime.lastError || revision !== this.preferredRevision) {
                    resolve(null);
                    return;
                }
                const eligible = tabs.filter((tab) => typeof tab.id === 'number' && isGameContentUrl(tab.url));
                if (this.preferredTabId !== null && eligible.some((tab) => tab.id === this.preferredTabId)) {
                    resolve(this.preferredTabId);
                    return;
                }
                const active = eligible.find((tab) => tab.active);
                resolve(active?.id ?? eligible[0]?.id ?? null);
            });
        });
    }

    send(tabId: number, message: unknown): Promise<unknown> {
        return new Promise((resolve, reject) => {
            const envelope = encodeTabRequest(message);
            if (!envelope) {
                reject(new Error('Invalid tab request'));
                return;
            }
            chrome.tabs.sendMessage(tabId, envelope, { frameId: 0 }, (response: unknown) => {
                if (chrome.runtime.lastError) {
                    reject(new Error(chrome.runtime.lastError.message));
                    return;
                }
                const matched = tabResponseSchema.safeParse(response);
                if (!matched.success || matched.data.requestId !== envelope.requestId) {
                    reject(new Error('Unmatched tab response'));
                    return;
                }
                resolve(matched.data.response);
            });
        });
    }
}
