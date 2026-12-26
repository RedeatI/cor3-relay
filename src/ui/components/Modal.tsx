import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useT } from '../i18n-context.js';

export interface ModalProps {
    readonly open: boolean;
    readonly title: string;
    readonly onClose: () => void;
    readonly children: ComponentChildren;
}

export function Modal({ open, title, onClose, children }: ModalProps) {
    const tr = useT();
    const dialog = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const element = dialog.current;
        if (!open || !element) return;
        const doc = element.ownerDocument;
        const trigger = doc.activeElement;
        element.showModal();
        return () => {
            element.close();
            // A conditional render can remove the dialog before native focus restoration.
            if (doc.activeElement === doc.body && trigger instanceof HTMLElement && trigger.isConnected) {
                trigger.focus({ preventScroll: true });
            }
        };
    }, [open]);

    if (!open) return null;
    return (
        <dialog
            ref={dialog}
            class="v2-modal"
            aria-label={title}
            onCancel={(event) => { event.preventDefault(); onClose(); }}
            onClick={(event) => {
                event.stopPropagation();
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <header class="v2-modal-header">
                <h2>{title}</h2>
                <button type="button" class="v2-modal-close" aria-label={tr('Close')} onClick={onClose}>×</button>
            </header>
            <div class="v2-modal-body">{children}</div>
        </dialog>
    );
}
