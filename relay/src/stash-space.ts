type Fields = Readonly<Record<string, unknown>>;
type Dimensions = { width: number; height: number };
type Rectangle = Dimensions & { x: number; y: number };
type AttachmentId = string | number;
type Attachment = Dimensions & { id: AttachmentId; canRotate: boolean };
type Placement = { attachmentId: AttachmentId; x: number; y: number; rotated: boolean };
type Stock = { fields: Fields; itemId: string; rectangle: Rectangle };
type Snapshot = { warehouse: Dimensions; capacity: number; freeCells: number; items: unknown[] };
type Sale = { itemId: string; quantity: number; totalCredits: number };
type KeepRule = { name: string; quantity: number };
type Candidate = Sale & { rectangle: Rectangle };
type SalePriceLimits = { enabled: boolean; unitCredits: number; stackCredits: number };

const MAX_GRID_CELLS = 4_096;
const MAX_ATTACHMENTS = 20;
const MAX_STACK_QUANTITY = 5;
const defaultSalePriceLimits = Object.freeze({ enabled: false, unitCredits: 5_000, stackCredits: 20_000 });
const MAX_KEEP_RULES = 20;
const MAX_KEEP_NAME = 80;
const MAX_KEEP_QUANTITY = 999_999;
const MAX_KEEP_TEXT = 2_000;
const CAPACITY_ERRORS = new Set([
    'insufficient stash capacity',
    'insufficient_capacity',
    'stash.error.insufficient',
    'stash.error.insufficient_capacity',
    'stash full',
    'stash is full',
    'no-space',
]);
const rewardSaleTiers = Object.freeze(['COMMON', 'RARE', 'SUPERRARE', 'EPIC']);
const defaultSaleTiers = Object.freeze(rewardSaleTiers.slice(0, 2));
const supportedSaleTiers = new Set(rewardSaleTiers);
const PROTECTED_METADATA = /quest|craft|favorit|pinned|^pin$|lock|unique|equip|attachment|bound|reserved|protect/i;

function objectFields(value: unknown): Fields | null {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : null;
}

function integer(value: unknown, minimum = 0): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;
}

function keepName(value: unknown): string | null {
    if (typeof value !== 'string' || value.length > MAX_KEEP_TEXT || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
    const name = value.normalize('NFKC').trim().replace(/\s+/gu, ' ');
    return name && name.length <= MAX_KEEP_NAME && !/[\p{Cc}\p{Cf}]/u.test(name) ? name : null;
}

function readKeepRules(raw: unknown): KeepRule[] | null {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > MAX_KEEP_RULES) return null;
    const result: KeepRule[] = [];
    const seen = new Set<string>();
    for (const row of raw) {
        const fields = objectFields(row);
        const name = keepName(fields?.name);
        const quantity = fields?.quantity;
        if (!name || !integer(quantity, 1) || quantity > MAX_KEEP_QUANTITY) return null;
        const key = name.toLowerCase();
        if (seen.has(key)) return null;
        seen.add(key);
        result.push({ name, quantity });
    }
    return result;
}

function parseKeepRules(raw: unknown): KeepRule[] | null {
    if (typeof raw !== 'string' || raw.length > MAX_KEEP_TEXT) return null;
    const rows = [];
    for (const line of raw.split(/\r?\n/u)) {
        if (!line.trim()) continue;
        const normalized = line.normalize('NFKC');
        const divider = normalized.lastIndexOf('=');
        if (divider < 0) return null;
        const quantity = normalized.slice(divider + 1).trim();
        if (!/^[1-9]\d{0,5}$/u.test(quantity)) return null;
        rows.push({ name: normalized.slice(0, divider), quantity: Number(quantity) });
    }
    return readKeepRules(rows);
}

function dimensions(fields: Fields): Dimensions | null {
    const { width, height } = fields;
    return integer(width, 1) && integer(height, 1) ? { width, height } : null;
}

function rewardSource(source: unknown): boolean {
    return source === 'EXPEDITION' || source === 'DRONE_MISSION';
}

function isCapacityError(error: unknown): boolean {
    if (typeof error !== 'string') return false;
    return CAPACITY_ERRORS.has(
        error
            .trim()
            .toLowerCase()
            .replace(/[.!]+$/, ''),
    );
}

function readAttachments(raw: unknown, capacity: number): { attachments: Attachment[]; cells: number } | null {
    if (!Array.isArray(raw) || !raw.length || raw.length > MAX_ATTACHMENTS) return null;
    const attachments: Attachment[] = [];
    const ids = new Set<string>();
    let cells = 0;

    for (const value of raw) {
        const fields = objectFields(value);
        if (!fields || !rewardSource(fields.source) || fields.claimedAt != null) return null;
        if (fields.type !== undefined && fields.type !== 'ITEM') return null;
        if (fields.status !== undefined && fields.status !== 'PENDING' && fields.status !== 'pending') return null;
        const { id } = fields;
        if (!(typeof id === 'string' && id.trim() && id === id.trim()) && !integer(id, 1)) return null;
        const key = String(id);
        const size = dimensions(fields);
        if (ids.has(key) || !size || (size.width !== size.height && typeof fields.canRotate !== 'boolean')) return null;
        ids.add(key);
        cells += size.width * size.height;
        if (cells > capacity) return null;
        attachments.push({ ...size, id, canRotate: fields.canRotate === true });
    }
    return { attachments, cells };
}

function readSaleTiers(value: unknown): string[] | null {
    if (value === undefined) return [...defaultSaleTiers];
    if (!Array.isArray(value) || value.length > rewardSaleTiers.length) return null;
    const selected = new Set(value);
    if (selected.size !== value.length || value.some(tier => !supportedSaleTiers.has(tier))) return null;
    return rewardSaleTiers.filter(tier => selected.has(tier));
}

function readSalePriceLimits(value: unknown): SalePriceLimits | null {
    if (value === undefined) return { ...defaultSalePriceLimits };
    const fields = objectFields(value);
    if (typeof fields?.enabled !== 'boolean' || !integer(fields.unitCredits, 1) || !integer(fields.stackCredits, 1)) return null;
    return { enabled: fields.enabled, unitCredits: fields.unitCredits, stackCredits: fields.stackCredits };
}

function saleValue(
    fields: Fields, allowedTiers = supportedSaleTiers, limits: SalePriceLimits = defaultSalePriceLimits,
): Omit<Sale, 'itemId'> | null {
    const { baseValue, canCraft, canDelete, canSell, category, quantity, sellPrice, tags, tier, type } = fields;
    if (
        typeof tier !== 'string' || !allowedTiers.has(tier) ||
        !rewardSource(fields.source) ||
        canCraft !== false ||
        canDelete !== true ||
        canSell !== true
    )
        return null;
    if (type !== undefined && type !== 'ITEM') return null;
    if (category !== undefined && (typeof category !== 'string' || /quest|craft|mission|story|key|blueprint/i.test(category)))
        return null;
    if (tags !== undefined && (!Array.isArray(tags) || tags.length)) return null;
    if (Object.entries(fields).some(([key, value]) => PROTECTED_METADATA.test(key) && value != null && value !== false))
        return null;
    if (!integer(quantity, 1) || quantity > MAX_STACK_QUANTITY || !integer(sellPrice, 1)) return null;
    const totalCredits = quantity * sellPrice;
    if (!Number.isSafeInteger(totalCredits)) return null;
    if (baseValue !== undefined && (!integer(baseValue, 1) || !Number.isSafeInteger(quantity * baseValue))) return null;
    const unitValue = typeof baseValue === 'number' ? Math.max(sellPrice, baseValue) : sellPrice;
    if (limits.enabled && (unitValue > limits.unitCredits || quantity * unitValue > limits.stackCredits)) return null;
    return { quantity, totalCredits };
}

function area({ width, height }: Dimensions): number {
    return width * height;
}

function visit(rectangle: Rectangle, stride: number, callback: (rowStart: number, rowEnd: number) => boolean): boolean {
    for (let y = rectangle.y; y < rectangle.y + rectangle.height; y++) {
        const rowStart = y * stride + rectangle.x;
        if (!callback(rowStart, rowStart + rectangle.width)) return false;
    }
    return true;
}

function isClear(grid: Uint8Array, stride: number, rectangle: Rectangle): boolean {
    return visit(rectangle, stride, (start, end) => {
        for (let index = start; index < end; index++) {
            if (grid[index]) return false;
        }
        return true;
    });
}

function paint(grid: Uint8Array, stride: number, rectangle: Rectangle, occupied: 0 | 1): void {
    visit(rectangle, stride, (start, end) => {
        grid.fill(occupied, start, end);
        return true;
    });
}

function findPlacement(grid: Uint8Array, warehouse: Dimensions, size: Dimensions): Rectangle | null {
    for (let y = 0; y <= warehouse.height - size.height; y++) {
        for (let x = 0; x <= warehouse.width - size.width; x++) {
            const rectangle = { x, y, width: size.width, height: size.height };
            if (isClear(grid, warehouse.width, rectangle)) return rectangle;
        }
    }
    return null;
}

function attachmentPosition(grid: Uint8Array, warehouse: Dimensions, attachment: Attachment) {
    const position = findPlacement(grid, warehouse, attachment);
    if (position) return { position, rotated: false };
    if (!attachment.canRotate || attachment.width === attachment.height) return null;
    const rotated = findPlacement(grid, warehouse, { width: attachment.height, height: attachment.width });
    return rotated && { position: rotated, rotated: true };
}

function placeAttachments(
    grid: Uint8Array,
    warehouse: Dimensions,
    attachments: readonly Attachment[],
): Placement[] | null {
    const placements: Placement[] = [];
    for (const attachment of attachments) {
        const fit = attachmentPosition(grid, warehouse, attachment);
        if (!fit) return null;
        const { position, rotated } = fit;
        paint(grid, warehouse.width, position, 1);
        placements.push({ attachmentId: attachment.id, x: position.x, y: position.y, rotated });
    }
    return placements;
}

function readSnapshot(rawStash: unknown): Snapshot | null {
    const stash = objectFields(rawStash);
    if (!stash) return null;
    const { currentUsage, gridWidth: width, items, maxCapacity, usableRows: height } = stash;
    if (!integer(width, 1) || !integer(height, 1) || !integer(currentUsage) || !Array.isArray(items)) return null;
    const capacity = width * height;
    if (capacity > MAX_GRID_CELLS || capacity !== maxCapacity || currentUsage > capacity || items.length > currentUsage)
        return null;
    const freeCells = capacity - currentUsage;
    if (stash.availableSpace !== undefined && stash.availableSpace !== freeCells) return null;
    if (stash.sortingTable != null) {
        const sorting = objectFields(stash.sortingTable);
        if (!sorting || !Array.isArray(sorting.items) || sorting.items.length) return null;
    }
    return { warehouse: { width, height }, capacity, freeCells, items };
}

function readStock({ warehouse, capacity, freeCells, items }: Snapshot): { grid: Uint8Array; stock: Stock[] } | null {
    const { width, height } = warehouse;
    const grid = new Uint8Array(capacity);
    const ids = new Set<string>();
    const stock: Stock[] = [];
    let occupiedCells = 0;

    for (const value of items) {
        const item = objectFields(value);
        if (!item || (item.location !== undefined && item.location !== 'stash')) return null;
        const { id, x, y } = item;
        const size = dimensions(item);
        if (typeof id !== 'string' || !id.trim() || ids.has(id) || !integer(x) || !integer(y) || !size) return null;
        // Most items report their occupied dimensions. A rotated item can
        // instead report its base dimensions, which is provable at an edge.
        const outside = x + size.width > width || y + size.height > height;
        const footprint = outside && item.rotated === true ? { width: size.height, height: size.width } : size;
        if (x + footprint.width > width || y + footprint.height > height) return null;
        const rectangle = { ...footprint, x, y };
        if (!isClear(grid, width, rectangle)) return null;
        ids.add(id);
        paint(grid, width, rectangle, 1);
        occupiedCells += area(rectangle);
        stock.push({ fields: item, itemId: id, rectangle });
    }
    return occupiedCells === capacity - freeCells ? { grid, stock } : null;
}

function planPlacements(rawStash: unknown, rawAttachments: unknown): Placement[] | null {
    const state = readSnapshot(rawStash);
    if (!state) return null;
    const rewards = readAttachments(rawAttachments, state.capacity);
    if (!rewards || rewards.cells > state.freeCells) return null;
    const occupancy = readStock(state);
    return occupancy ? placeAttachments(occupancy.grid, state.warehouse, rewards.attachments) : null;
}

function hasCapacityBlock(state: Snapshot, rewards: NonNullable<ReturnType<typeof readAttachments>>, grid: Uint8Array) {
    // A failed batch placement can reflect ordering, so it never proves a need
    // to sell. A single item with no possible position is decisive.
    return rewards.cells > state.freeCells ||
        rewards.attachments.some(attachment => !attachmentPosition(grid, state.warehouse, attachment));
}

function placementBlocked(rawStash: unknown, rawAttachments: unknown): boolean {
    const state = readSnapshot(rawStash);
    if (!state) return false;
    const rewards = readAttachments(rawAttachments, state.capacity);
    const occupancy = rewards && readStock(state);
    return !!rewards && !!occupancy && hasCapacityBlock(state, rewards, occupancy.grid);
}

function capacityFingerprint(rawStash: unknown): string {
    const state = readSnapshot(rawStash);
    if (!state) return '';
    const occupancy = readStock(state);
    if (!occupancy) return '';
    return JSON.stringify([
        state.warehouse.width, state.warehouse.height, state.freeCells,
        occupancy.stock.map(({ fields, itemId, rectangle }) => [
            itemId, rectangle.x, rectangle.y, rectangle.width, rectangle.height,
            keepName(fields.name)?.toLowerCase() ?? null,
            integer(fields.quantity, 1) ? fields.quantity : null,
            typeof fields.tier === 'string' ? fields.tier : null,
            integer(fields.baseValue, 1) ? fields.baseValue : null,
            saleValue(fields)?.totalCredits ?? null,
        ]),
    ]);
}

function selectSale(
    rawStash: unknown, rawAttachments: unknown, rawRules?: unknown, rawTiers?: unknown, rawLimits?: unknown,
): Sale | null {
    const state = readSnapshot(rawStash);
    const rules = readKeepRules(rawRules);
    const tiers = readSaleTiers(rawTiers);
    const limits = readSalePriceLimits(rawLimits);
    if (!state || !rules || !tiers?.length || !limits) return null;
    const allowedTiers = new Set(tiers);
    const rewards = readAttachments(rawAttachments, state.capacity);
    if (!rewards) return null;
    const occupancy = readStock(state);
    if (!occupancy || !hasCapacityBlock(state, rewards, occupancy.grid)) return null;

    const protectedCounts = new Map(
        rules.map(({ name, quantity }) => [name.toLowerCase(), { minimum: quantity, counted: 0, reliable: true }]),
    );
    if (protectedCounts.size)
        for (const { fields } of occupancy.stock) {
            const key = keepName(fields.name)?.toLowerCase();
            const record = key ? protectedCounts.get(key) : undefined;
            if (!record) continue;
            if (!integer(fields.quantity, 1) || !Number.isSafeInteger(record.counted + fields.quantity)) {
                record.reliable = false;
            } else {
                record.counted += fields.quantity;
            }
        }

    const candidates: Candidate[] = [];
    const deficit = rewards.cells - state.freeCells;
    for (const { fields, itemId, rectangle } of occupancy.stock) {
        if (area(rectangle) < deficit || !/^[a-z0-9_-]{1,100}$/iu.test(itemId)) continue;
        const candidate = saleValue(fields, allowedTiers, limits);
        if (!candidate) continue;
        if (protectedCounts.size) {
            const key = keepName(fields.name)?.toLowerCase();
            if (!key) continue;
            const record = protectedCounts.get(key);
            if (record && (!record.reliable || record.counted - candidate.quantity < record.minimum)) continue;
        }
        candidates.push({ ...candidate, itemId, rectangle });
    }

    candidates.sort(
        (left, right) =>
            left.totalCredits - right.totalCredits ||
            left.quantity - right.quantity ||
            area(left.rectangle) - area(right.rectangle) ||
            left.itemId.localeCompare(right.itemId),
    );
    const best = candidates.find((candidate) => {
        const remaining = occupancy.grid.slice();
        paint(remaining, state.warehouse.width, candidate.rectangle, 0);
        return placeAttachments(remaining, state.warehouse, rewards.attachments) !== null;
    });
    return best ? { itemId: best.itemId, quantity: best.quantity, totalCredits: best.totalCredits } : null;
}

Object.assign(globalThis, {
    Cor3StashSpace: Object.freeze({ isCapacityError, planPlacements, placementBlocked, selectSale, capacityFingerprint, readKeepRules, parseKeepRules, readSaleTiers, readSalePriceLimits }),
});

export {};
