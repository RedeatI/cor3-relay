import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const runtime = vm.createContext({});
const compiled = new URL('../extension/stash-space.js', import.meta.url);
vm.runInContext(readFileSync(compiled, 'utf8'), runtime);
const { isCapacityError, planPlacements, selectSale, parseKeepRules } = runtime.Cor3StashSpace;

function item(id, x, y, fields = {}) {
    return {
        id, x, y, location: 'stash', width: 1, height: 1, quantity: 1,
        tier: 'COMMON', source: 'EXPEDITION', canSell: true, canDelete: true,
        canCraft: false, sellPrice: 5, ...fields,
    };
}

function reward(fields = {}) {
    return { id: 'reward', type: 'ITEM', source: 'DRONE_MISSION', width: 1, height: 1, claimedAt: null, ...fields };
}

function stash(width, height, items, fields = {}) {
    return {
        gridWidth: width, usableRows: height, maxCapacity: width * height, sortingTable: { items: [] },
        currentUsage: items.reduce((used, piece) => used + piece.width * piece.height, 0), items, ...fields,
    };
}

function sale(state, attachments, rules) {
    const result = selectSale(state, attachments, rules);
    return result ? { ...result } : result;
}

test('capacity errors require an explicit stash-full reason', () => {
    for (const reason of ['Insufficient stash capacity', 'stash.error.insufficient_capacity', 'Stash full.']) {
        assert.equal(isCapacityError(reason), true, reason);
    }
    for (const reason of ['capacity check timed out', 'not enough liquidity', 'socket closed', 'stash full checks unavailable', undefined]) {
        assert.equal(isCapacityError(reason), false, reason);
    }
});

test('selects one complete stack with the lowest total value and leaves input intact', () => {
    const state = stash(3, 1, [
        item('unit-cheaper', 0, 0, { quantity: 3, sellPrice: 20 }),
        item('stack-cheaper', 1, 0, { quantity: 2, sellPrice: 25 }),
        item('valuable', 2, 0, { sellPrice: 800 }),
    ]);
    const attachments = [reward()];
    const snapshot = structuredClone({ state, attachments });
    assert.deepEqual(sale(state, attachments), { itemId: 'stack-cheaper', quantity: 2, totalCredits: 50 });
    assert.deepEqual({ state, attachments }, snapshot);
});

test('rejects protected, expensive and unclassified items', () => {
    const protections = [
        { tier: 'RARE' }, { tier: 'QUEST' }, { tier: undefined }, { canCraft: true }, { canCraft: undefined },
        { canDelete: false }, { canSell: false }, { canUse: true }, { source: 'QUEST_REWARD' },
        { source: undefined }, { tags: ['quest'] }, { tags: ['new-category'] }, { tags: null },
        { isLocked: true }, { isFavorited: true }, { pin: true }, { isUnique: true }, { isEquipped: true },
        { equipmentId: 'gear' }, { questId: 'mission' }, { mailAttachmentId: 'attachment' },
        { category: 'CRAFTING_MATERIALS' }, { type: 'HARDWARE' }, { favorite: 'unknown' },
        { quantity: 6 }, { quantity: 0 }, { quantity: undefined }, { quantity: 2, sellPrice: 251 },
        { quantity: 2, baseValue: 300 }, { sellPrice: NaN }, { sellPrice: '10' },
    ];
    for (const fields of protections) {
        const state = stash(1, 1, [item('protected', 0, 0, fields)]);
        assert.equal(sale(state, [reward()]), null, JSON.stringify(fields));
    }

    const state = stash(1, 1, [item('known-flags', 0, 0, {
        quantity: 5, sellPrice: 100, baseValue: 100, isLocked: false, isFavorite: false, tags: [],
    })]);
    assert.deepEqual(sale(state, [reward()]), { itemId: 'known-flags', quantity: 5, totalCredits: 500 });
});

test('uses effective rotated stash dimensions and proves attachment placement after sale', () => {
    const state = stash(3, 2, [
        item('vertical', 0, 0, { height: 2, rotated: true, sellPrice: 50 }),
        item('horizontal', 1, 0, { width: 2, sellPrice: 20 }),
        item('locked', 1, 1, { width: 2, locked: true }),
    ]);
    assert.equal(sale(state, [reward({ height: 2, canRotate: false })])?.itemId, 'vertical');
    assert.equal(sale(state, [reward({ height: 2, canRotate: true })])?.itemId, 'horizontal');
    assert.equal(sale(state, [reward({ height: 2 })]), null);
});

test('plans the ordinary fallback with the same placement rules and original attachment IDs', () => {
    const state = stash(3, 2, [item('vertical', 0, 0, { height: 2, rotated: true }), item('locked', 1, 1, { locked: true })]);
    const attachments = [reward({ id: 104, height: 2, canRotate: true }), reward({ id: 'second' })];
    const result = planPlacements(state, attachments);
    assert.deepEqual(Array.from(result, entry => ({ ...entry })), [
        { attachmentId: 104, x: 2, y: 0, rotated: false },
        { attachmentId: 'second', x: 1, y: 0, rotated: false },
    ]);

    const horizontal = stash(2, 1, []);
    assert.deepEqual(Array.from(planPlacements(horizontal, attachments.slice(0, 1)), entry => ({ ...entry })), [
        { attachmentId: 104, x: 0, y: 0, rotated: true },
    ]);
    assert.equal(planPlacements({ ...state, currentUsage: 1 }, attachments), null);
});

test('requires enough space for all attachments and never plans multiple sales', () => {
    const attachments = [reward(), reward({ id: 'second', source: 'EXPEDITION' })];
    assert.equal(sale(stash(2, 1, [item('a', 0, 0), item('b', 1, 0)]), attachments), null);
    assert.equal(sale(stash(2, 1, [item('both', 0, 0, { width: 2 })]), attachments)?.itemId, 'both');
    assert.equal(sale(stash(2, 1, [item('both', 0, 0, { width: 2 })]), [reward(), reward()]), null);
    assert.equal(sale(stash(2, 1, [item('both', 0, 0, { width: 2 })]), [reward({ claimedAt: '<claimed>' })]), null);
    assert.equal(sale(stash(2, 1, [item('both', 0, 0, { width: 2 })]), [reward({ status: 'claimed' })]), null);
    assert.equal(sale(stash(2, 1, [item('both', 0, 0, { width: 2 })]), [reward({ source: 'QUEST_REWARD' })]), null);
});

test('does not sell for fragmentation, unfinished sorting or inconsistent geometry', () => {
    const fragmented = stash(2, 2, [item('a', 0, 0), item('b', 1, 1)]);
    assert.equal(sale(fragmented, [reward({ width: 2, canRotate: false })]), null);

    const full = stash(1, 1, [item('a', 0, 0)]);
    assert.equal(sale({ ...full, sortingTable: { items: [item('staged', 0, 0)] } }, [reward()]), null);
    assert.equal(sale({ ...full, maxCapacity: 2 }, [reward()]), null);
    assert.equal(sale({ ...full, currentUsage: 2 }, [reward()]), null);
    assert.equal(sale({ ...full, availableSpace: 1 }, [reward()]), null);
    assert.equal(sale(stash(2, 1, [item('a', 0, 0), item('b', 0, 0)]), [reward()]), null);
    assert.equal(sale(stash(2, 1, [item('a', 0, 0), item('a', 1, 0)]), [reward()]), null);
    assert.equal(sale(stash(2, 1, [item('a', 1, 0, { width: 2 })]), [reward()]), null);
    assert.equal(sale(stash(5000, 1, [item('a', 0, 0)], { currentUsage: 5000 }), [reward()]), null);
});

test('named minimum keeps are counted across all same-name stacks', () => {
    const items = [
        item('cheapest', 0, 0, { name: 'Common  Part', quantity: 2, sellPrice: 1 }),
        item('matching-reserve', 1, 0, { name: 'common part', quantity: 3, isLocked: true }),
        item('other', 2, 0, { name: 'Common Part B', sellPrice: 15 }),
    ];
    const state = stash(3, 1, items);
    assert.equal(sale(state, [reward()], [{ name: 'ＣＯＭＭＯＮ Part', quantity: 4 }])?.itemId, 'other');
    assert.equal(sale(state, [reward()], [{ name: 'common part', quantity: 3 }])?.itemId, 'cheapest');
    assert.equal(sale(state, [reward()], [])?.itemId, 'cheapest');
});

test('unknown item names and unconfirmed matching quantities cannot bypass a keep rule', () => {
    const state = stash(3, 1, [
        item('cheap', 0, 0, { name: 'Common Part', sellPrice: 1 }),
        item('uncounted', 1, 0, { name: 'Common Part', quantity: '4' }),
        item('unnamed', 2, 0, { shortName: 'Part' }),
    ]);
    assert.equal(sale(state, [reward()], [{ name: 'Common Part', quantity: 1 }]), null);
    assert.equal(sale(state, [reward()], null), null);
    assert.equal(sale(state, [reward()], [{ name: 'Common Part', quantity: '1' }]), null);
});

test('keep rule editor validates amounts, duplicate names, limits and full-width separators', () => {
    const parsed = parseKeepRules('  Ｐａｒｔ  Kit ＝ ２ \r\n\n备件 = 3');
    assert.deepEqual(JSON.parse(JSON.stringify(parsed)), [{ name: 'Part Kit', quantity: 2 }, { name: '备件', quantity: 3 }]);
    assert.equal(parseKeepRules('').length, 0);
    for (const text of ['Part Kit = 0', 'Part Kit = -1', 'Part Kit=1.5', 'Part Kit=1e3', 'Part=1\nＰＡＲＴ=2',
        ' = 4', 'Name = 1000000', 'Part Kit', Array.from({ length: 21 }, (_, index) => 'Part ' + index + '=1').join('\n')]) {
        assert.equal(parseKeepRules(text), null, text);
    }
});
