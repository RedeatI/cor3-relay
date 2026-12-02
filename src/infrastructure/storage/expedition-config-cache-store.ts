import { z } from 'zod';
import type { ExpeditionLocation } from '../../domains/expeditions/model.js';
import type { StorageArea } from './storage-area.js';
import { VersionedRepository } from './versioned-repository.js';

const KEY = 'v2.expeditionConfigCache';
const SCHEMA_VERSION = 1;

const goalSchema = z.object({ id: z.string(), name: z.string() }).strict();
const zoneSchema = z.object({ id: z.string(), name: z.string(), goals: z.array(goalSchema) }).strict();
const locationSchema = z.object({ id: z.string(), name: z.string(), zones: z.array(zoneSchema) }).strict();
const entrySchema = z.object({
    at: z.number(),
    locations: z.array(locationSchema),
}).strict();
const cacheSchema = z.record(z.string(), entrySchema);

type ExpeditionConfigCache = z.infer<typeof cacheSchema>;

export class ExpeditionConfigCacheStore {
    private memory: ExpeditionConfigCache | null = null;
    private loading: Promise<ExpeditionConfigCache> | null = null;
    private writeQueue: Promise<void> = Promise.resolve();
    private readonly repository: VersionedRepository<ExpeditionConfigCache>;

    constructor(area: StorageArea) {
        this.repository = new VersionedRepository({
            area,
            key: KEY,
            schema: cacheSchema,
            schemaVersion: SCHEMA_VERSION,
            migrate: (data) => {
                const parsed = cacheSchema.safeParse(data);
                return parsed.success ? parsed.data : null;
            },
        });
    }

    private async load(): Promise<ExpeditionConfigCache> {
        if (this.memory) return this.memory;
        this.loading ??= this.repository.get().then(stored => {
            this.memory = stored ?? {};
            return this.memory;
        }).finally(() => { this.loading = null; });
        return this.loading;
    }

    async get(marketKey: string): Promise<readonly ExpeditionLocation[] | null> {
        const cache = await this.load();
        const entry = Object.hasOwn(cache, marketKey) ? cache[marketKey] : undefined;
        return entry && entry.locations.length > 0 ? entry.locations : null;
    }

    async set(marketKey: string, locations: readonly ExpeditionLocation[]): Promise<void> {
        if (locations.length === 0) return;
        const run = async (): Promise<void> => {
            const cache = await this.load();
            const next = {
                ...cache,
                [marketKey]: {
                    at: Date.now(),
                    locations: locations.map((location) => ({
                        id: location.id,
                        name: location.name,
                        zones: location.zones.map((zone) => ({
                            id: zone.id,
                            name: zone.name,
                            goals: zone.goals.map((goal) => ({ id: goal.id, name: goal.name })),
                        })),
                    })),
                },
            };
            await this.repository.set(next);
            this.memory = next;
        };
        const next = this.writeQueue.then(run);
        this.writeQueue = next.catch(() => {});
        return next;
    }
}
