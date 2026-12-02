import { bridgeEnvelopeSchema, type BridgeEnvelope } from '../../contracts/bridge.js';
import type { ContextName } from '../../contracts/bridge.js';
import type { BridgeClientTransport } from './bridge-client.js';
import type { BridgeServerTransport } from './bridge-server.js';

/**
 * Page-world bridge transport using window.postMessage.
 * It is intentionally limited to the page/content contexts; extension contexts
 * use ChromeRuntimeBridgeTransport instead.
 */
export class WindowBridgeTransport implements BridgeClientTransport, BridgeServerTransport {
    constructor(
        private readonly target: ContextName,
        private readonly token?: string,
    ) {
        if (token) {
            // Content owns the capability token for this page instance. The
            // main-world listener accepts bridge envelopes only after hello.
            // A malicious same-origin script can observe this message, so this
            // raises the bar but does not replace a privileged execution world.
            window.postMessage({ type: 'V2_BRIDGE_HELLO', bridgeToken: token }, window.location.origin);
        }
    }

    send(request: BridgeEnvelope): Promise<unknown> {
        return new Promise((resolve, reject) => {
            const cleanup = (): void => {
                window.clearTimeout(timer);
                window.removeEventListener('message', listener);
            };
            const listener = (event: MessageEvent): void => {
                if (event.source !== window || event.origin !== window.location.origin) return;
                const parsed = bridgeEnvelopeSchema.safeParse(event.data);
                if (!parsed.success || parsed.data.replyTo !== request.id) return;
                const response = parsed.data;
                if (response.source !== request.target || response.target !== request.source || response.type !== request.type) return;
                if (this.token && response.bridgeToken !== this.token) return;
                cleanup();
                resolve(event.data);
            };

            const timer = window.setTimeout(() => {
                cleanup();
                reject(new Error('Page bridge request timed out'));
            }, request.timeoutMs ?? 5000);
            window.addEventListener('message', listener);
            try {
                window.postMessage(this.token ? { ...request, bridgeToken: this.token } : request, window.location.origin);
            } catch (error) {
                cleanup();
                reject(error);
            }
        });
    }

    start(handler: (request: unknown) => Promise<BridgeEnvelope | null>): () => void {
        let session: { readonly token: string } | null = null;
        const listener = (event: MessageEvent): void => {
            if (event.source !== window || event.origin !== window.location.origin) return;
            const hello = event.data as { type?: unknown; bridgeToken?: unknown } | null;
            if (hello?.type === 'V2_BRIDGE_HELLO' && typeof hello.bridgeToken === 'string') {
                if (session?.token !== hello.bridgeToken) session = { token: hello.bridgeToken };
                return;
            }
            const current = session;
            const parsed = bridgeEnvelopeSchema.safeParse(event.data);
            if (!parsed.success || parsed.data.target !== this.target || parsed.data.replyTo !== undefined) return;
            if (current === null || parsed.data.bridgeToken !== current.token) return;
            void handler(event.data)
                .then((response) => {
                    if (response && session === current) {
                        window.postMessage({ ...response, bridgeToken: current.token }, window.location.origin);
                    }
                })
                .catch(() => {});
        };
        window.addEventListener('message', listener);
        return () => {
            session = null;
            window.removeEventListener('message', listener);
        };
    }
}
