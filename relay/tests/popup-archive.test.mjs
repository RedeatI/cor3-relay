import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { popupLanguageFixture } from './popup-language-fixture.mjs';

const read = file => readFileSync(new URL('../extension/' + file, import.meta.url), 'utf8');
const source = read('popup.js');
const helpers = source.slice(source.indexOf('  function _h('), source.indexOf('  function _clearEl('));
const archive = source.slice(source.indexOf('  function renderArchivedExpeditions('), source.indexOf('  async function refreshArchivedOnly('));

class Node {
    constructor(tag, value = '') {
        this.tag = tag;
        this.value = value;
        this.children = [];
        this.attributes = {};
        this.events = {};
        this.style = {};
        this.className = '';
        this.dataset = {};
        this.classList = {
            toggle: (name, force) => {
                const classes = new Set(this.className.split(' ').filter(Boolean));
                const next = force ?? !classes.has(name);
                if (next) classes.add(name);
                else classes.delete(name);
                this.className = [...classes].join(' ');
                return next;
            },
        };
    }
    get textContent() {
        return this.value + this.children.map(child => child.textContent).join('');
    }
    appendChild(...nodes) {
        for (const node of nodes) this.children.push(...(node.tag === '#fragment' ? node.children : [node]));
    }
    replaceChildren(...nodes) {
        this.children = [];
        this.appendChild(...nodes);
    }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, callback) { this.events[name] = callback; }
}

function fixture(data, lang = 'en') {
    const container = new Node('div');
    const context = vm.createContext({
        URL,
        Node,
        document: {
            createElement: tag => new Node(tag),
            createTextNode: value => new Node('#text', value),
            createDocumentFragment: () => new Node('#fragment'),
        },
        archivedExpContainer: container,
        ...popupLanguageFixture(() => lang),
        data,
    });
    vm.runInContext(read('loadout-details.js'), context);
    vm.runInContext(helpers + archive + '\nrenderArchivedExpeditions(data);', context);
    return container;
}

function descendants(node) {
    return [node, ...node.children.flatMap(descendants)];
}

test('archive only colors confirmed outcomes, while completion and unknowns remain neutral', () => {
    const data = { items: [
        { outcome: 'FULL_SUCCESS' }, { outcome: 'PARTIAL_SUCCESS' },
        { status: 'FAILED' }, { status: 'COMPLETED' }, { outcome: 'Future outcome' },
        { outcome: 42 }, null,
    ] };
    const tags = descendants(fixture(data)).filter(node => node.className.startsWith('outcome-tag'));
    assert.deepEqual(tags.map(node => node.className), [
        'outcome-tag outcome-full', 'outcome-tag outcome-partial', 'outcome-tag outcome-fail',
        'outcome-tag', 'outcome-tag', 'outcome-tag',
    ]);
    assert.equal(tags[3].textContent, 'COMPLETED');
    assert.equal(tags[4].textContent, 'Outcome unconfirmed');
    assert.equal(tags[5].textContent, 'Outcome unconfirmed');
    assert.match(fixture([{}], 'zh').textContent, /结果未确认/);
});

test('archive keeps labels literal and uses the existing game image policy for thumbnails', () => {
    const container = fixture({ data: [{
        mercenary: { callsign: '<em>Display Name</em>' },
        locationName: '<strong>Game Location</strong>',
        objectiveName: '<i>Objective</i>',
        riskScore: 0,
        totalCost: 0,
        completedAt: 'unknown date',
        containerData: { items: [
            { item: { name: '<em>Game Item</em>', imageUrl: 'https://cdn.cor3.gg/drop.webp?temp=1#look', tier: 'Epic' } },
            { item: { name: 'Third party thumbnail', imageUrl: 'https://outside.invalid/drop.png', tier: 'rare unrelated' } },
            null,
        ] },
    }] });
    const nodes = descendants(container);
    assert.match(container.textContent, /<em>Display Name<\/em>/);
    assert.match(container.textContent, /<strong>Game Location<\/strong>/);
    assert.match(container.textContent, /<i>Objective<\/i>/);
    assert.match(container.textContent, /<em>Game Item<\/em>/);
    assert.match(container.textContent, /Cost: 0.*Risk: 0/);
    assert.doesNotMatch(container.textContent, /Invalid Date/);
    assert.ok(nodes.every(node => !['em', 'strong', 'i'].includes(node.tag)));
    const images = nodes.filter(node => node.tag === 'img');
    assert.equal(images.length, 1);
    assert.equal(images[0].attributes.src, 'https://cdn.cor3.gg/drop.webp');
    assert.equal(images[0].attributes.referrerpolicy, 'no-referrer');
    const button = nodes.find(node => node.tag === 'button');
    assert.equal(button.attributes['aria-expanded'], 'false');
    button.events.click();
    assert.equal(button.attributes['aria-expanded'], 'true');
    assert.ok(nodes.some(node => node.className === 'expandable-body openExtended'));
});

test('the production popup loads the existing URL validator before the archive renderer', () => {
    assert.match(read('popup.html'), /<script src="loadout-details\.js"><\/script>\s*<script src="popup\.js"><\/script>/);
});
