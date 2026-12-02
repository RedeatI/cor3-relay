import { describe, expect, it } from 'vitest';
import { mapExpeditionOverview } from './map.js';
import { partitionExpeditions } from './view.js';

const expedition = {
    id: 'exp-1',
    status: 'IN_PROGRESS',
    locationName: 'Skylift Remains',
    mercenary: null,
    totalCost: null,
    riskScore: null,
    hasInsurance: null,
    endsAt: null,
    messages: null,
};

describe('expedition mapping', () => {
    it('keeps incomplete or negated statuses active while marking explicit completion', () => {
        const pending = ['NOT_READY', 'INCOMPLETE', 'CLAIM_FAILED', 'PARTIAL_SUCCESS'];
        const complete = ['COMPLETED', ' ready-to-claim ', 'CLAIMED', 'FULL_SUCCESS'];
        const overview = mapExpeditionOverview({
            expeditions: [...pending, ...complete].map(status => ({ ...expedition, id: status, status })),
        }, {}, {}, {});
        const partition = partitionExpeditions(overview);

        expect(partition.active.map(entry => entry.status)).toEqual(pending);
        expect(partition.completed.map(entry => entry.status)).toEqual(complete);
    });

    it('keeps an active expedition whose optional fields are null', () => {
        const overview = mapExpeditionOverview({ expeditions: [expedition] }, {}, {}, {});
        expect(overview.active).toHaveLength(1);
        expect(overview.active[0]).toMatchObject({ id: 'exp-1', status: 'IN_PROGRESS', locationName: 'Skylift Remains' });
    });

    it('keeps an active expedition even when optional fields have unexpected types', () => {
        const overview = mapExpeditionOverview({
            expeditions: [{ ...expedition, totalCost: '250', riskScore: 'high', mercenary: { callsign: 'Nova' } }],
        }, {}, {}, {});
        expect(overview.active).toHaveLength(1);
        expect(overview.active[0]?.mercenaryName).toBe('Nova');
    });

    it('accepts an active array wrapper', () => {
        const overview = mapExpeditionOverview({ active: [expedition] }, {}, {}, {});
        expect(overview.active).toHaveLength(1);
    });

    it('surfaces an in-progress archived expedition when active is empty', () => {
        const overview = mapExpeditionOverview({}, { expeditions: [expedition] }, {}, {});
        expect(overview.active).toHaveLength(1);
        expect(overview.archived).toHaveLength(0);
    });

    it('keeps the active expedition when a message entry is malformed', () => {
        const overview = mapExpeditionOverview({ expeditions: [{ ...expedition, messages: [{ weird: true }] }] }, {}, {}, {});
        expect(overview.active).toHaveLength(1);
        expect(overview.decisions).toHaveLength(0);
    });

    it('extracts decisions that use the options field instead of decisionOptions', () => {
        const overview = mapExpeditionOverview({
            expeditions: [{
                ...expedition,
                messages: [{
                    id: 'msg-options',
                    expeditionId: 'exp-1',
                    content: 'Pick one',
                    isResolved: false,
                    options: [{ id: 'opt-a', label: 'A', risk: 2, lootModifier: 2 }],
                }],
            }],
        }, {}, {}, {});
        expect(overview.decisions).toHaveLength(1);
        expect(overview.decisions[0]?.options[0]?.id).toBe('opt-a');
    });

    it('drops already resolved decisions', () => {
        const overview = mapExpeditionOverview({
            expeditions: [],
            decisions: [{ id: 'old', expeditionId: 'exp-1', isResolved: true, options: [{ id: 'a' }] }],
        }, {}, {}, {});
        expect(overview.decisions).toHaveLength(0);
    });

    it('extracts decisions from nullable message containers', () => {
        const overview = mapExpeditionOverview({
            expeditions: [{
                ...expedition,
                messages: [{
                    id: 'msg-1',
                    expeditionId: 'exp-1',
                    content: 'Pick one',
                    isResolved: false,
                    decisionDeadline: null,
                    decisionOptions: [{ id: 'opt-1', label: 'Go' }],
                }],
            }],
        }, {}, {}, {});
        expect(overview.decisions).toHaveLength(1);
        expect(overview.decisions[0]?.options[0]).toMatchObject({ id: 'opt-1', label: 'Go' });
    });
});

it('discards malformed and already expired direct decisions without hiding the active view', () => {
    const overview = mapExpeditionOverview({
        expeditions: [expedition],
        decisions: [
            null,
            { id: 'bad', expeditionId: expedition.id, options: {} },
            { id: 'expired', expeditionId: expedition.id, decisionDeadline: '2000-01-01T00:00:00Z', options: [{ id: 'a' }] },
            { id: 'current', expeditionId: expedition.id, options: [{ id: 'b' }] },
            { id: 'orphan', options: [{ id: 'c' }] },
        ],
    }, {}, {}, {});
    expect(overview.active).toHaveLength(1);
    expect(overview.decisions.map(decision => decision.id)).toEqual(['current']);
});
