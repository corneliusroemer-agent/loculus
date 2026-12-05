/**
 * Splits a semicolon-separated string, removes duplicate entries (after trimming,
 * ignoring case), and rejoins them with '; '.
 */
export function deduplicateSemicolonSeparated(value: string | null | undefined): string {
    if (value == null) return '';
    const parts = value
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    const byKey = new Map<string, string>();
    for (const part of parts) {
        byKey.set(part.toLowerCase(), part);
    }
    return [...byKey.values()].join('; ');
}
