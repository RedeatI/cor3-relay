import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type {
    InventoryItemView,
    InventoryPreviewResult,
    InventorySummary,
    PopupPortal,
} from '../../../application/popup/portal.js';
import type { SpecialistPurchase, SpecialistState } from '../../../domains/specialists/model.js';
import type { TranslateSource } from '../../i18n-context.js';
import type { InventorySellTag, InventorySellTier } from '../../pages/InventoryPage.js';

/**
 * Warehouse inventory, specialists and bulk selling (H8 phase 7).
 */

export interface InventoryState {
    readonly inventory: InventorySummary | null;
    readonly inventoryItems: readonly InventoryItemView[];
    readonly inventoryFilter: string;
    readonly setInventoryFilter: (value: string) => void;
    readonly inventoryStatus: string;
    readonly setInventoryStatus: (value: string) => void;
    readonly inventoryBusy: boolean;
    readonly inventorySorting: boolean;
    readonly sortingTableItems: number;
    readonly specialists: SpecialistState | null;
    readonly specialistError: string | null;
    readonly specialistBusy: boolean;
    readonly sellTier: InventorySellTier;
    readonly sellTag: InventorySellTag;
    readonly sellPreview: InventoryPreviewResult | null;
    readonly sellConfirm: boolean;
    readonly sellingItemId: string | null;
    readonly loadInventory: () => Promise<void>;
    readonly changeSellTier: (tier: InventorySellTier) => void;
    readonly changeSellTag: (tag: InventorySellTag) => void;
    readonly sellInventoryFilter: () => Promise<void>;
    readonly sellInventoryItem: (itemId: string) => Promise<void>;
    readonly purchaseSpecialist: (purchase: SpecialistPurchase) => Promise<void>;
    readonly sortInventory: (mode: 'smart' | 'compact') => Promise<void>;
}

export function useInventory(portal: PopupPortal, tt: TranslateSource): InventoryState {
    const [inventory, setInventory] = useState<InventorySummary | null>(null);
    const [inventoryItems, setInventoryItems] = useState<readonly InventoryItemView[]>([]);
    const [inventoryFilter, setInventoryFilter] = useState('');
    const [specialists, setSpecialists] = useState<SpecialistState | null>(null);
    const [specialistError, setSpecialistError] = useState<string | null>(null);
    const [sellConfirm, setSellConfirm] = useState(false);
    const [sellingItemId, setSellingItemId] = useState<string | null>(null);
    const [inventoryStatus, setInventoryStatus] = useState('Inventory not loaded');
    const [inventoryLoading, setInventoryLoading] = useState(false);
    const [inventoryMutating, setInventoryBusy] = useState(false);
    const [inventorySorting, setInventorySorting] = useState(false);
    const [specialistBusy, setSpecialistBusy] = useState(false);
    const [sellTier, setSellTier] = useState<InventorySellTier>('COMMON');
    const [sellTag, setSellTag] = useState<InventorySellTag>('none');
    const [sellPreview, setSellPreview] = useState<InventoryPreviewResult | null>(null);
    const [sortingTableItems, setSortingTableItems] = useState(0);

    const loadRevision = useRef(0);
    const selection = useRef({ tier: sellTier, tag: sellTag });
    const previewRevision = useRef(0);
    const displayedPreview = useRef<InventoryPreviewResult | null>(null);
    const confirmedPreview = useRef<InventoryPreviewResult | null>(null);
    const previewFlight = useRef<{ revision: number; pending: Promise<InventoryPreviewResult | null> } | null>(null);
    const sellingFilter = useRef(false);

    const invalidatePreview = useCallback(() => {
        ++previewRevision.current;
        displayedPreview.current = null;
        confirmedPreview.current = null;
        setSellPreview(null);
        setSellConfirm(false);
    }, []);

    const loadInventory = useCallback(async () => {
        const revision = ++loadRevision.current;
        invalidatePreview();
        setInventoryLoading(true);
        try {
            const [view, specialistResponse] = await Promise.all([portal.inventoryView(), portal.specialistView()]);
            if (revision !== loadRevision.current) return;
            if (specialistResponse.ok) {
                setSpecialists(specialistResponse.value);
                setSpecialistError(null);
            } else {
                setSpecialistError(specialistResponse.error.message);
            }
            if (view.ok) {
                invalidatePreview();
                setInventory(view.value.summary);
                setInventoryItems(view.value.items);
                setSortingTableItems(view.value.sortingTableItems);
                setInventoryStatus('');
            } else {
                setInventoryStatus(view.error.message);
            }
        } catch (error) {
            if (revision === loadRevision.current) setInventoryStatus(String(error));
        } finally {
            if (revision === loadRevision.current) setInventoryLoading(false);
        }
    }, [portal, invalidatePreview]);

    useEffect(() => {
        void loadInventory();
        return () => { ++loadRevision.current; ++previewRevision.current; };
    }, [loadInventory]);

    const refreshSellPreview = useCallback((revision: number) => {
        if (revision !== previewRevision.current) return Promise.resolve(null);
        if (displayedPreview.current) return Promise.resolve(displayedPreview.current);
        if (previewFlight.current?.revision === revision) return previewFlight.current.pending;
        const { tier, tag } = selection.current;
        const pending = (async () => {
            try {
                const response = await portal.previewInventoryFilter([tier], tag);
                if (revision !== previewRevision.current) return null;
                if (!response.ok) {
                    setInventoryStatus(response.error.message);
                    return null;
                }
                displayedPreview.current = response.value;
                setSellPreview(response.value);
                return response.value;
            } catch (error) {
                if (revision === previewRevision.current) setInventoryStatus(String(error));
                return null;
            }
        })();
        previewFlight.current = { revision, pending };
        void pending.then(() => {
            if (previewFlight.current?.pending === pending) previewFlight.current = null;
        });
        return pending;
    }, [portal]);

    useEffect(() => {
        if (inventoryItems.length === 0) return;
        const revision = previewRevision.current;
        const timer = setTimeout(() => { void refreshSellPreview(revision); }, 150);
        return () => clearTimeout(timer);
    }, [inventoryItems, sellTier, sellTag, refreshSellPreview]);

    const changeSellTier = useCallback((tier: InventorySellTier) => {
        if (selection.current.tier === tier) return;
        selection.current = { ...selection.current, tier };
        invalidatePreview();
        setSellTier(tier);
    }, [invalidatePreview]);

    const changeSellTag = useCallback((tag: InventorySellTag) => {
        if (selection.current.tag === tag) return;
        selection.current = { ...selection.current, tag };
        invalidatePreview();
        setSellTag(tag);
    }, [invalidatePreview]);

    const sellInventoryFilter = useCallback(async () => {
        if (sellingFilter.current) return;
        sellingFilter.current = true;
        setInventoryBusy(true);
        const revision = previewRevision.current;
        const { tier, tag } = selection.current;
        try {
            const preview = await refreshSellPreview(revision);
            if (!preview || revision !== previewRevision.current) return;
            if (preview.stacks === 0) {
                setInventoryStatus(tt('No sellable items match the selected filters'));
                return;
            }
            if (confirmedPreview.current !== preview) {
                confirmedPreview.current = preview;
                setSellConfirm(true);
                setInventoryStatus(tt('Confirm selling {count} stack(s). Items above RARE are always skipped.', { count: preview.stacks }));
                return;
            }
            invalidatePreview();
            setInventoryStatus(tt('Selling filtered items...'));
            const response = await portal.sellInventoryFilter([tier], tag);
            if (response.ok) {
                await loadInventory();
                setInventoryStatus(`${tt('Sold {stacks} stack(s), {quantity} item(s)', { stacks: response.value.soldStacks, quantity: response.value.soldQuantity })}: ${response.value.sellValue} cr${response.value.protectedStacks > 0 ? tt(' · {count} protected item(s) kept', { count: response.value.protectedStacks }) : ''}${response.value.failed.length > 0 ? tt(' · {count} failed', { count: response.value.failed.length }) : ''}${response.value.mailClaimed ? tt(' · mail claimed {count}', { count: response.value.mailClaimed }) : ''}`);
            } else {
                setInventoryStatus(response.error.message);
            }
        } catch (error) {
            setInventoryStatus(String(error));
        } finally {
            sellingFilter.current = false;
            setInventoryBusy(false);
        }
    }, [portal, refreshSellPreview, invalidatePreview, loadInventory, tt]);

    const sellInventoryItem = useCallback(async (itemId: string) => {
        if (sellingItemId !== null) return;
        setSellingItemId(itemId);
        const response = await portal.sellInventoryItem(itemId, 1);
        setInventoryStatus(response.ok
            ? tt('Sold {quantity} × {name} for {value} credits', { quantity: response.value.quantity, name: response.value.name, value: response.value.sellValue })
            : response.error.message);
        setSellingItemId(null);
        if (response.ok) await loadInventory();
    }, [portal, sellingItemId, loadInventory, tt]);

    const purchaseSpecialist = useCallback(async (purchase: SpecialistPurchase) => {
        setSpecialistBusy(true);
        try {
            const response = await portal.purchaseSpecialist(purchase);
            if (response.ok) {
                setInventoryStatus(tt('Purchase sent. Refreshing warehouse expansion...'));
                await new Promise((resolve) => setTimeout(resolve, 2000));
                await loadInventory();
            } else {
                setInventoryStatus(response.error.message);
            }
        } finally {
            setSpecialistBusy(false);
        }
    }, [portal, loadInventory, tt]);

    const sortInventory = useCallback(async (mode: 'smart' | 'compact') => {
        setInventoryBusy(true);
        setInventorySorting(true);
        setInventoryStatus(tt('Planning {mode} layout...', { mode: mode === 'smart' ? tt('smart') : tt('compact') }));
        try {
            const response = await portal.sortInventory(mode);
            if (response.ok) {
                setInventoryStatus(`${response.value.mode}: ${response.value.moves}${response.value.fallback ? ` ${tt('(compact fallback)')}` : ''}${response.value.notice ? ` — ${response.value.notice}` : ''}`);
                await loadInventory();
            } else {
                setInventoryStatus(response.error.message);
            }
        } finally {
            setInventorySorting(false);
            setInventoryBusy(false);
        }
    }, [portal, loadInventory, tt]);

    return {
        inventory,
        inventoryItems,
        inventoryFilter,
        setInventoryFilter,
        inventoryStatus,
        setInventoryStatus,
        inventoryBusy: inventoryLoading || inventoryMutating,
        inventorySorting,
        sortingTableItems,
        specialists,
        specialistError,
        specialistBusy,
        sellTier,
        sellTag,
        sellPreview,
        sellConfirm,
        sellingItemId,
        loadInventory,
        changeSellTier,
        changeSellTag,
        sellInventoryFilter,
        sellInventoryItem,
        purchaseSpecialist,
        sortInventory,
    };
}
