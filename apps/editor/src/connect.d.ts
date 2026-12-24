/** Transport owned by the studio webview. The host rejects stale revisions. */
export function api<T = unknown>(op: string, args?: Record<string, unknown>): Promise<T>;
