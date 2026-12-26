// Generated from relay/src/relay-motion.ts. Do not edit this artifact directly.
"use strict";(()=>{var h=`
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
`,f=new WeakSet,v=new WeakMap,d=new WeakMap;function x(e){if(f.has(e))return;let t="head"in e?e.head:e,i=t.ownerDocument.createElement("style");i.textContent=h,t.append(i),f.add(e)}function g(e){let t=e.ownerDocument;if(!e.isConnected||t.visibilityState!=="visible"||!e.animate)return null;let i=t.defaultView?.matchMedia("(prefers-reduced-motion: no-preference) and (forced-colors: none)");return i?.matches?i:null}function w(e,t){let i=d.get(e),r=g(e),o=e.ownerDocument,l=i&&r?e.offsetHeight:null;if(i?.(),!r)return;let a=e.inert,s;function n(){d.get(e)===n&&(d.delete(e),o.removeEventListener("visibilitychange",n),r?.removeEventListener("change",n),s?.cancel(),delete e.dataset.relayFold,!t&&!a&&(e.inert=!1))}d.set(e,n);try{e.dataset.relayFold=t?"in":"out",t||(e.inert=!0);let c=e.offsetHeight;if(!c){n();return}let p=l??(t?0:c),m=Math.min(1,p/c),u="perspective(740px) translateY(-3px) rotateX(-4deg)",y="perspective(740px) translateY(0) rotateX(0deg)";s=e.animate([{height:p+"px",opacity:m,transform:m<.5?u:y},{height:(t?c:0)+"px",opacity:t?1:0,transform:t?y:u}],{duration:165,id:"relay-disclosure",easing:"cubic-bezier(.22,.74,.24,1)"}),o.addEventListener("visibilitychange",n),r.addEventListener("change",n),s.finished.then(n,n)}catch{n()}}function b(e,t,i){let r=e.ownerDocument,o=v.get(e)??new Map;o.get(t)?.();let l=g(e);if(!l)return;let a=r.createElement("span");a.className=t,a.inert=!0,a.setAttribute("aria-hidden","true"),a.style.pointerEvents="none";let s;function n(){o.get(t)===n&&(o.delete(t),r.removeEventListener("visibilitychange",n),l?.removeEventListener("change",n),s?.cancel(),a.remove())}o.set(t,n),v.set(e,o),r.addEventListener("visibilitychange",n),l.addEventListener("change",n);try{e.append(a),s=i(a),s.finished.then(n,n)}catch{n()}}function E(e,t){b(e,"relay-mirror",i=>(i.style.setProperty("--relay-previous",t),i.animate([{opacity:1},{opacity:.98,offset:.54},{opacity:0}],{duration:340,id:"relay-theme-mirror",easing:"ease-out"})))}function L(e){b(e,"relay-sparks",t=>(t.style.cssText="position:absolute;pointer-events:none;top:50%;right:16px;width:2px;height:2px;border-radius:50%;background:currentColor;color:var(--relay-success,#82e6c7);box-shadow:-13px -4px,-8px -10px,0 -8px,8px -5px,10px 3px,5px 9px,-4px 7px,-11px 6px;",t.animate([{opacity:0,transform:"scale(.18) rotate(-14deg)"},{opacity:1,transform:"scale(.67) rotate(0deg)",offset:.24},{opacity:0,transform:"scale(1.28) rotate(14deg)"}],{duration:420,id:"relay-confirmed",easing:"cubic-bezier(.2,.68,.36,1)"})))}Object.assign(globalThis,{Cor3RelayMotion:Object.freeze({install:x,disclose:w,celebrate:L,mirror:E})});})();
