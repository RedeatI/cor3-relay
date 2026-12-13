import { reviewCopy } from './review-copy.ts';
import { workflowMessages } from './workflow-pack.ts';
import type { MessageTemplate } from './catalog.ts';
import { c3Chinese } from './c3-pack.ts';
import { centerChinese } from './center-pack.ts';
import { devtoolsChinese } from './devtools-pack.ts';
import type { MessageId } from './en.ts';
import { popupChinese } from './popup-pack.ts';

import { expeditionFeedback } from './expedition-feedback-pack.ts';

export const messages = {
    'c3.job.batchStarted': '本轮开始 {time}',
    'c3.job.currentElapsed': '当前委托 {time} 开始 · 已运行 {elapsed}',
    'popup.marketJobsCurrent': '当前委托',
    'popup.marketJobsHistory': '委托历史',
    'popup.marketJobsShowMore': '显示更多',
    'popup.marketJobAvailable': '可接取',
    'popup.marketJobTaken': '已接取',
    'popup.marketJobReady': '待交付',
    'popup.marketJobFailed': '失败',
    'popup.marketJobCompleted': '已完成',
    ...workflowMessages.zh,
    ...expeditionFeedback.zh,
    ...reviewCopy.zh,
    ...popupChinese,
    ...c3Chinese,
    ...centerChinese,
    ...devtoolsChinese,
    'popup.openSidePanel': '在侧栏打开',
    'popup.sidePanelOpenFailed': '浏览器未能打开侧边栏，可在这里重试。',
    'popup.refreshAll': '刷新所有数据',
    'popup.changeTheme': '切换主题',
    'popup.closeItemDetails': '关闭商品详情',
    'popup.updatedMinutesAgo': '更新于 {minutes} 分钟前',
    'popup.updatedHoursMinutesAgo': '更新于 {hours} 小时 {minutes} 分钟前',
    'popup.repairMinutesRemaining': '{minutes} 分钟后完成',
    'popup.ramCapacity': 'RAM 容量',
    'popup.marketServerUnreachable': '⚠️ 暂时无法连接 {market} 市场服务器。',
    'popup.marketReputationProgress': '声望进度',
    'popup.marketReputationLocked': '等级锁定',
    'popup.marketReputationMax': '已达满级',
    'popup.rentedStashSlots': '租用栏位：{count}',
    'popup.lootItemCount': '战利品（{count} 件）',
    'popup.installedAndPublicVersions': '已安装 v{installed} / 公开版 v{published}',
    'popup.jobTypesEnabled': '已启用 {count}/{total} 种类型',
    'popup.releaseChecking': '正在检查 GitHub 发行版…',
    'popup.releaseRateLimited': 'GitHub 暂时拒绝更新查询，请稍后重试。',
    'popup.releaseUnconfirmed': '暂时无法核实公开发行版，请稍后重试。',
    'popup.detectedAndReference': '检测到：{detected} · 参考版本：{reference}',
    'popup.targetSystemVersion': '目标系统版本：{reference}！',
    'c3.panel.title': 'COR3 Relay',
    'c3.panel.close': '关闭面板',
    'c3.panel.open': '打开 COR3 Relay',
    'c3.panel.controls': 'COR3 Relay 游戏内面板',
    'c3.tabs.tasks': '任务',
    'c3.tabs.operations': '操作',
    'c3.tabs.operationsShort': '操作',
    'c3.tabs.status': '状态',
    'c3.heading.contracts': '市场委托',
    'c3.heading.marketExperience': '市场等级与经验',
    'c3.heading.refresh': '刷新数据',
    'c3.market.levelRestriction': '游戏标记该市场有升级限制。',
    'c3.status.connection': '连接与队列',
    'c3.status.automation': '自动功能',
    'c3.status.cache': '数据缓存',
    'c3.status.events': '近期事件',
} as const satisfies Readonly<Record<MessageId, MessageTemplate>>;
