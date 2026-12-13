import { reviewCopy } from './review-copy.ts';
import { workflowMessages } from './workflow-pack.ts';
import type { MessageTemplate } from './catalog.ts';
import { c3English } from './c3-pack.ts';
import { centerEnglish } from './center-pack.ts';
import { devtoolsEnglish } from './devtools-pack.ts';
import { popupEnglish } from './popup-pack.ts';

import { expeditionFeedback } from './expedition-feedback-pack.ts';

export const messages = {
    'c3.job.batchStarted': 'Batch started at {time}',
    'c3.job.currentElapsed': 'Current job started at {time} · {elapsed} elapsed',
    'popup.marketJobsCurrent': 'Current jobs',
    'popup.marketJobsHistory': 'Job history',
    'popup.marketJobsShowMore': 'Show more',
    'popup.marketJobAvailable': 'Available',
    'popup.marketJobTaken': 'Accepted',
    'popup.marketJobReady': 'Ready to turn in',
    'popup.marketJobFailed': 'Failed',
    'popup.marketJobCompleted': 'Completed',
    ...workflowMessages.en,
    ...expeditionFeedback.en,
    ...reviewCopy.en,
    ...popupEnglish,
    ...c3English,
    ...centerEnglish,
    ...devtoolsEnglish,
    'popup.openSidePanel': 'Open as side panel',
    'popup.sidePanelOpenFailed': 'The browser could not open the side panel. Try again from here.',
    'popup.refreshAll': 'Refresh all data',
    'popup.changeTheme': 'Change theme',
    'popup.closeItemDetails': 'Close item details',
    'popup.updatedMinutesAgo': 'Updated {minutes}m ago',
    'popup.updatedHoursMinutesAgo': 'Updated {hours}h {minutes}m ago',
    'popup.repairMinutesRemaining': '{minutes}m remaining',
    'popup.ramCapacity': 'RAM capacity',
    'popup.marketServerUnreachable': '⚠️ {market} market server is currently unreachable.',
    'popup.marketReputationProgress': 'Progress',
    'popup.marketReputationLocked': 'Level locked',
    'popup.marketReputationMax': 'Max level',
    'popup.rentedStashSlots': 'Rented slots: {count}',
    'popup.lootItemCount': { count: 'count', forms: { one: 'Loot ({count} item)', other: 'Loot ({count} items)' } },
    'popup.installedAndPublicVersions': 'Installed v{installed} / Public v{published}',
    'popup.jobTypesEnabled': '{count}/{total} types enabled',
    'popup.releaseChecking': 'Checking GitHub releases…',
    'popup.releaseRateLimited': 'GitHub rejected the update check. Try again later.',
    'popup.releaseUnconfirmed': 'Could not verify the public release. Try again later.',
    'popup.detectedAndReference': 'Detected: {detected} · Reference: {reference}',
    'popup.targetSystemVersion': 'Aim for {reference} system version!',
    'c3.panel.title': 'COR3 Relay',
    'c3.panel.close': 'Close panel',
    'c3.panel.open': 'Open COR3 Relay',
    'c3.panel.controls': 'COR3 Relay in-game panel',
    'c3.tabs.tasks': 'Tasks',
    'c3.tabs.operations': 'Operations',
    'c3.tabs.operationsShort': 'Ops',
    'c3.tabs.status': 'Status',
    'c3.heading.contracts': 'Market contracts',
    'c3.heading.marketExperience': 'Market levels and XP',
    'c3.heading.refresh': 'Refresh data',
    'c3.market.levelRestriction': 'The game reports a level restriction for this market.',
    'c3.status.connection': 'Connection and queue',
    'c3.status.automation': 'Automation settings',
    'c3.status.cache': 'Cached data',
    'c3.status.events': 'Recent events',
} as const satisfies Readonly<Record<string, MessageTemplate>>;

export type MessageId = keyof typeof messages;
