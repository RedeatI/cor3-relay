import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { celebrate, disclose, install, mirror } from './relay-motion.ts';

function fixture() {
    const media = Object.assign(new EventTarget(), { matches: true });
    const motions: {end: () => void, cancelled: boolean, frames: Keyframe[], id: string}[] = [];
    function animate(frames: Keyframe[], options: KeyframeAnimationOptions) {
        let end!: () => void;
        const finished = new Promise<void>(resolve => { end = resolve; });
        const entry = {end, cancelled: false, frames, id: options.id ?? ''};
        motions.push(entry);
        return { finished, cancel() { entry.cancelled = true; end(); } };
    }
    const layers = new Set<unknown>();
    const doc = Object.assign(new EventTarget(), {
        visibilityState: 'visible', defaultView: {matchMedia: () => media},
        createElement: () => {
            const el = { animate, style: { setProperty() {} }, setAttribute() {}, remove() { layers.delete(el); } };
            return el;
        },
    });
    const element = {
        ownerDocument: doc, dataset: {} as Record<string, string>, offsetHeight: 140,
        isConnected: true, inert: false, animate, append(el: unknown) { layers.add(el); },
    };
    const node = element as unknown as HTMLElement;
    function clean() {
        assert.equal(getEventListeners(doc, 'visibilitychange').length, 0);
        assert.equal(getEventListeners(media, 'change').length, 0);
        assert.equal(element.dataset.relayFold, undefined);
        assert.equal(layers.size, 0);
    }
    return {doc, media, element, node, motions, clean, layers};
}

test('the shared sheet mounts only once per root', () => {
    const {element, layers} = fixture();
    const root = {head: element} as unknown as Document;
    install(root);
    install(root);
    assert.equal(layers.size, 1);
});

test('reversing a fold restores input immediately and ignores the stale animation callback', async () => {
    const {node, element, motions, clean} = fixture();
    disclose(node, false);
    assert.equal(element.inert, true);
    element.offsetHeight = 42;
    disclose(node, true);
    await Promise.resolve();
    assert.equal(element.inert, false);
    assert.equal(element.dataset.relayFold, 'in');
    assert.equal(motions[0]!.cancelled, true);
    assert.equal(motions[1]!.frames[0]!.height, '42px');
    motions[1]!.end();
    await Promise.resolve();
    clean();
});

test('a hidden page retires all feedback, preserving preexisting input locks', () => {
    const {doc, node, element, motions, layers, clean} = fixture();
    element.inert = true;
    disclose(node, false);
    mirror(node, '#123');
    mirror(node, '#345');
    celebrate(node);
    assert.deepEqual(motions.map(motion => motion.id), [
        'relay-disclosure', 'relay-theme-mirror', 'relay-theme-mirror', 'relay-confirmed',
    ]);
    assert.equal(motions[1]!.cancelled, true);
    assert.equal(layers.size, 2);
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    clean();
    assert.equal(element.inert, true);
    assert.ok(motions.every(motion => motion.cancelled));
    mirror(node, '#222');
    disclose(node, true);
    celebrate(node);
    assert.equal(motions.length, 4);
    clean();
});

test('motion preference changes, detached nodes and zero height never leave a closing element inert', () => {
    const {media, element, motions, node, clean} = fixture();
    disclose(node, false);
    media.matches = false;
    media.dispatchEvent(new Event('change'));
    assert.equal(element.inert, false);
    disclose(node, false);
    mirror(node, '#eee');
    celebrate(node);
    media.matches = true;
    element.offsetHeight = 0;
    disclose(node, false);
    element.isConnected = false;
    celebrate(node);
    assert.equal(element.inert, false);
    assert.equal(motions.length, 1);
    clean();
});

test('a failed animation does not affect the underlying control or leave decoration', () => {
    const {node, element, doc, clean} = fixture();
    const fail = () => { throw new Error('animation unavailable'); };
    element.animate = fail;
    const create = doc.createElement;
    doc.createElement = () => {
        const layer = create();
        layer.animate = fail;
        return layer;
    };
    celebrate(node);
    mirror(node, '#111');
    disclose(node, false);
    assert.equal(element.inert, false);
    clean();
});
