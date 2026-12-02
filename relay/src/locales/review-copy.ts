import type { Language } from './registry.ts';

const keys = [
    'popup.refreshWaiting',
    'popup.refreshCacheUnconfirmed',
    'popup.refreshUnconfirmed',
    'popup.noExpeditionEvents',
    'popup.expeditionEventsUnavailable',
    'runtime.event.queued',
    'runtime.event.started',
    'runtime.event.finished',
    'runtime.event.cancelled',
] as const;
type Key = typeof keys[number];
type CopyFor<Keys extends readonly string[]> = { readonly [Index in keyof Keys]: string };

function pack(values: CopyFor<typeof keys>) {
    return Object.fromEntries(keys.map((key, index) => [key, values[index]])) as Record<Key, string>;
}

export const reviewCopy = {
    en: pack([
        'Refreshing…', 'No new data received. Showing the last saved data ({last}).',
        'No new data received. Any displayed data is from the last successful read.',
        'No expedition events on this page yet.', 'The expedition log for this page is unavailable.',
        'Operation queued', 'Operation started', 'Operation finished', 'Queued operation cancelled',
    ]),
    zh: pack([
        '正在刷新…', '未收到新数据，以下仍是上次保存的数据（{last}）。',
        '未收到新数据。若有数据显示，来自上次成功读取。',
        '此游戏页暂无远征事件。', '无法读取此游戏页的远征日志。',
        '操作已排队', '操作已开始', '操作已结束', '已取消排队中的操作',
    ]),
    de: pack([
        'Wird aktualisiert…', 'Keine neuen Daten empfangen. Letzter gespeicherter Stand ({last}).',
        'Keine neuen Daten empfangen. Angezeigte Daten stammen aus der letzten erfolgreichen Abfrage.',
        'Auf dieser Seite gibt es noch keine Expeditionseinträge.', 'Das Expeditionsprotokoll dieser Seite ist nicht verfügbar.',
        'Vorgang in der Warteschlange', 'Vorgang gestartet', 'Vorgang beendet', 'Wartender Vorgang abgebrochen',
    ]),
    es: pack([
        'Actualizando…', 'No se recibieron datos nuevos. Se muestran los últimos datos guardados ({last}).',
        'No se recibieron datos nuevos. Los datos visibles corresponden a la última lectura correcta.',
        'Esta página aún no tiene eventos de expedición.', 'El registro de expediciones de esta página no está disponible.',
        'Operación en cola', 'Operación iniciada', 'Operación finalizada', 'Operación en cola cancelada',
    ]),
    fr: pack([
        'Actualisation…', 'Aucune nouvelle donnée reçue. Dernières données enregistrées ({last}).',
        'Aucune nouvelle donnée reçue. Les données affichées proviennent de la dernière lecture réussie.',
        'Cette page ne contient encore aucun événement d’expédition.', 'Le journal des expéditions de cette page est indisponible.',
        'Opération en attente', 'Opération lancée', 'Opération terminée', 'Opération en attente annulée',
    ]),
    ja: pack([
        '更新中…', '新しいデータを受信できませんでした。前回保存したデータを表示しています（{last}）。',
        '新しいデータを受信できませんでした。表示中のデータは前回取得に成功したものです。',
        'このページには遠征イベントがまだありません。', 'このページの遠征ログを読み込めません。',
        '操作をキューに追加しました', '操作を開始しました', '操作が終了しました', '待機中の操作を取り消しました',
    ]),
    ru: pack([
        'Обновление…', 'Новые данные не получены. Показаны последние сохранённые данные ({last}).',
        'Новые данные не получены. Отображаемые данные получены при последнем успешном чтении.',
        'На этой странице пока нет событий экспедиций.', 'Журнал экспедиций этой страницы недоступен.',
        'Операция в очереди', 'Операция начата', 'Операция завершена', 'Операция удалена из очереди',
    ]),
} satisfies Record<Language, Record<Key, string>>;
