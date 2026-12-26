/* Finite visual feedback shared by the isolated C3 roots and the extension views.
 * No timers, input interception, storage access, game calls or document snapshots. */
const sheet = `
@media (prefers-reduced-motion: no-preference) and (forced-colors: none) {
  :host, :root {
    --relay-time: 165ms;
    --relay-fold: opacity 130ms ease-out, transform var(--relay-time) ease-out,
        block-size var(--relay-time) cubic-bezier(.22,.8,.25,1);
    --relay-turn: perspective(740px) translateY(-3px) rotateX(-4deg);
  }
  /* The browser owns toggle state. A second click reverses the running transition. */
  details::details-content {
    opacity: 0;
    transform-origin: top;
    transform: var(--relay-turn);
    transition: var(--relay-fold), content-visibility var(--relay-time) allow-discrete;
  }
  details[open]::details-content { opacity: 1; transform: none }
  details:not([open])::details-content { pointer-events: none; interactivity: inert }
  .settings-group { transition: padding-bottom var(--relay-time) ease-out }
  [data-relay-fold] {
    overflow: clip !important;
    box-sizing: border-box !important;
    transform-origin: top;
  }
  [data-relay-fold="out"] {
    display: block !important;
    pointer-events: none !important;
  }
  @supports (interpolate-size: allow-keywords) {
    details::details-content { interpolate-size: allow-keywords; block-size: 0; overflow: clip }
    details[open]::details-content { block-size: auto }
  }
  /* Firefox animates real children, but snaps display on ::details-content. */
  @supports selector(details::details-content) and (not (interpolate-size: allow-keywords)) {
    details::details-content {
      opacity: 1; transform: none;
      transition: content-visibility var(--relay-time) step-end allow-discrete;
    }
    details[open]::details-content { transition-timing-function: step-start }
    details > :not(summary) {
      transform-origin: top;
      transition: opacity 135ms ease-out, transform var(--relay-time) ease-out;
    }
    details:not([open]) > :not(summary) { opacity: 0; transform: var(--relay-turn) }
    @starting-style {
      details[open]:not([data-relay-restored]) > :not(summary) { opacity: 0; transform: var(--relay-turn) }
    }
    .popup-connection details::details-content {
      display: grid; grid-template-rows: 0fr; overflow: clip; content-visibility: visible; visibility: hidden;
      transition: grid-template-rows var(--relay-time) ease, visibility var(--relay-time);
    }
    .popup-connection details[open]::details-content { grid-template-rows: 1fr; visibility: visible }
    .popup-connection details > :not(summary) { min-height: 0; overflow: clip }
    #mainView .popup-connection details:not([open]) > :not(summary) { padding: 0 }
  }
  @supports not selector(details::details-content) {
    details[open] > :not(summary) { animation: relay-open 150ms ease-out }
    @keyframes relay-open { from { opacity: .55; transform: translateY(-3px) } }
  }
  /* The independent scale property leaves existing translations and hit areas in place. */
  :is(button, [role=button]):not(:disabled,[aria-disabled=true]):not(#launcher) {
    transition-property: background-color, border-color, color, scale;
    transition-duration: 120ms, 120ms, 120ms, 230ms;
    transition-timing-function: ease-out, ease-out, ease-out, cubic-bezier(.18,1.82,.36,1);
  }
  :is(button, [role=button]):not(:disabled,[aria-disabled=true]):not(#launcher):active {
    scale: .968 .935; transition-duration: 70ms;
  }
  :is(.expandable-header, .valuable-server-header) :is(.expand-arrow,.expand-arrow-sub),
  .loadout-sw-details-toggle svg, #mainView .popup-connection summary::after, #togglesShowMoreBtn::after {
    transition: transform var(--relay-time) ease, margin var(--relay-time) ease;
  }
}
`;

const styled = new WeakSet<ShadowRoot | Document>();
const effects = new WeakMap<HTMLElement, Map<string, () => void>>();
const folds = new WeakMap<HTMLElement, () => void>();

export function install(root: Document | ShadowRoot) {
    if (styled.has(root)) return;
    const parent = 'head' in root ? root.head : root;
    const style = parent.ownerDocument.createElement('style');
    style.textContent = sheet;
    parent.append(style);
    styled.add(root);
}

function preferences(node: HTMLElement) {
    const doc = node.ownerDocument;
    if (!node.isConnected || doc.visibilityState !== 'visible' || !node.animate) return null;
    const pref = doc.defaultView?.matchMedia('(prefers-reduced-motion: no-preference) and (forced-colors: none)');
    return pref?.matches ? pref : null;
}

/** Run only after a user toggle. Data refreshes restore the final layout directly.
 * CSS display transitions still snap on Firefox. A closing node is briefly visible
 * for paint only, with focus and clicks disabled from the first frame. */
export function disclose(node: HTMLElement, open: boolean) {
    const previous = folds.get(node);
    const pref = preferences(node);
    const doc = node.ownerDocument;
    const from = previous && pref ? node.offsetHeight : null;
    previous?.();
    if (!pref) return;
    const wasInert = node.inert;
    let animation: Animation | undefined;
    function finish() {
        if (folds.get(node) !== finish) return;
        folds.delete(node);
        doc.removeEventListener('visibilitychange', finish);
        pref?.removeEventListener('change', finish);
        animation?.cancel();
        delete node.dataset.relayFold;
        if (!open && !wasInert) node.inert = false;
    }
    folds.set(node, finish);
    try {
        node.dataset.relayFold = open ? 'in' : 'out';
        if (!open) node.inert = true;
        const height = node.offsetHeight;
        if (!height) { finish(); return; }
        const start = from ?? (open ? 0 : height);
        const fraction = Math.min(1, start / height);
        const folded = 'perspective(740px) translateY(-3px) rotateX(-4deg)';
        const flat = 'perspective(740px) translateY(0) rotateX(0deg)';
        animation = node.animate([
            {height: start + 'px', opacity: fraction, transform: fraction < .5 ? folded : flat},
            {height: (open ? height : 0) + 'px', opacity: open ? 1 : 0, transform: open ? flat : folded},
        ], {duration: 165, id: 'relay-disclosure', easing: 'cubic-bezier(.22,.74,.24,1)'});
        doc.addEventListener('visibilitychange', finish);
        pref.addEventListener('change', finish);
        void animation.finished.then(finish, finish);
    } catch {
        finish();
    }
}

// Keep at most one effect of each kind per host, also when a popup closes mid-flight.
function overlay(host: HTMLElement, name: string, play: (layer: HTMLElement) => Animation) {
    const doc = host.ownerDocument;
    const active = effects.get(host) ?? new Map<string, () => void>();
    active.get(name)?.();
    const pref = preferences(host);
    if (!pref) return;
    const layer = doc.createElement('span');
    layer.className = name;
    layer.inert = true;
    layer.setAttribute('aria-hidden', 'true');
    layer.style.pointerEvents = 'none';
    let animation: Animation | undefined;
    function clear() {
        if (active.get(name) !== clear) return;
        active.delete(name);
        doc.removeEventListener('visibilitychange', clear);
        pref?.removeEventListener('change', clear);
        animation?.cancel();
        layer.remove();
    }
    active.set(name, clear);
    effects.set(host, active);
    doc.addEventListener('visibilitychange', clear);
    pref.addEventListener('change', clear);
    try {
        host.append(layer);
        animation = play(layer);
        void animation.finished.then(clear, clear);
    } catch {
        clear();
    }
}

/** Reveal the new palette synchronously under two mirrored, translucent fronts. */
export function mirror(host: HTMLElement, from: string) {
    overlay(host, 'relay-mirror', layer => {
        layer.style.setProperty('--relay-previous', from);
        return layer.animate([{opacity: 1}, {opacity: .98, offset: .54}, {opacity: 0}],
            {duration: 340, id: 'relay-theme-mirror', easing: 'ease-out'});
    });
}

/** A single composited ring of sparks, anchored inside a confirmed status. */
export function celebrate(host: HTMLElement) {
    overlay(host, 'relay-sparks', layer => {
        layer.style.cssText = 'position:absolute;pointer-events:none;top:50%;right:16px;width:2px;height:2px;'
            + 'border-radius:50%;background:currentColor;color:var(--relay-success,#82e6c7);'
            + 'box-shadow:-13px -4px,-8px -10px,0 -8px,8px -5px,10px 3px,5px 9px,-4px 7px,-11px 6px;';
        return layer.animate([
            {opacity: 0, transform: 'scale(.18) rotate(-14deg)'},
            {opacity: 1, transform: 'scale(.67) rotate(0deg)', offset: .24},
            {opacity: 0, transform: 'scale(1.28) rotate(14deg)'},
        ], {duration: 420, id: 'relay-confirmed', easing: 'cubic-bezier(.2,.68,.36,1)'});
    });
}

Object.assign(globalThis, {Cor3RelayMotion: Object.freeze({install, disclose, celebrate, mirror})});
