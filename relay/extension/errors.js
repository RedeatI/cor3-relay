// Account-scoped error storage. Keep the newest 200 diagnostics.
const COR3_ERRORS_KEY = 'cor3_errors';
/**
 * Read persisted errors, or sanitize errors already fetched by an export.
 * @returns {Promise<Array>} Array of error entries
 */
async function cor3GetErrors(entries) {
    if (entries === undefined) {
        const data = await Cor3CenterStore.get(COR3_ERRORS_KEY);
        entries = data[COR3_ERRORS_KEY];
    }
    return globalThis.Cor3RunLog?.errorRows(entries) ?? [];
}

/**
 * Log an error to storage.
 * @param {string} source - The extension context where the error occurred
 * @param {string|Error} error - The error message or Error object
 * @param {object} [context] - Additional diagnostic fields
 */
async function cor3LogError(source, error, context) {
    try {
        const [entry] = globalThis.Cor3RunLog?.errorRows([{
            timestamp: new Date().toISOString(),
            source,
            message: error instanceof Error ? error.message : String(error),
            stack: error instanceof Error ? error.stack : undefined,
            context: context || undefined
        }]) ?? [];
        if (entry) await Cor3CenterStore.appendError(entry);
    } catch {
        console.warn('[COR3 Relay] Error storage is unavailable.');
    }
}

/** Clear all stored errors for the current account. */
async function cor3ClearErrors() {
    await Cor3CenterStore.remove(COR3_ERRORS_KEY);
}
