import {
    explicitGameLanguageSource, isMessageType, isTabId, readLanguageFromGameTab, viewerReadType, viewReadType,
    type GameLanguageReply, type GameLanguageSender, type GameLanguageTabs,
} from './game-ui-language-view.ts';

type SendResponse = (reply: GameLanguageReply | null) => void;
type WorkerApi = {
    runtime?: {
        id?: string;
        getURL?(path: string): string;
        onMessage?: {
            addListener(listener: (request: unknown, sender: GameLanguageSender, reply: SendResponse) => true | undefined): void;
        };
    };
    tabs?: GameLanguageTabs;
};

export function installGameLanguageWorker(api: WorkerApi): void {
    const { runtime, tabs } = api;
    const devtoolsUrl = runtime?.getURL?.('devtools-panel.html');
    const viewerUrl = runtime?.getURL?.('devtools-log-viewer.html');
    if (!runtime?.id || !devtoolsUrl || !viewerUrl || !tabs) return;
    runtime.onMessage?.addListener((request, sender, reply) => {
        if (sender.id !== runtime.id || typeof request !== 'object' || request === null ||
            !('tabId' in request) || !isTabId(request.tabId)) return;
        const devtools = sender.url === devtoolsUrl && isMessageType(request, viewReadType);
        const viewer = isMessageType(request, viewerReadType) && !sender.tab?.pendingUrl &&
            sender.url?.startsWith(viewerUrl + '?') === true &&
            explicitGameLanguageSource(new URL(sender.url).search) === request.tabId;
        if (!devtools && !viewer) return;
        void readLanguageFromGameTab(tabs, request.tabId, { waitForCompletion: true })
            .then(result => reply(result ?? null), () => reply(null));
        return true;
    });
}

const host = globalThis as typeof globalThis & { chrome?: WorkerApi; browser?: WorkerApi };
const api = host.browser ?? host.chrome;
if (api) installGameLanguageWorker(api);
