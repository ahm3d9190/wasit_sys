export interface DataMutationDetail {
  method: string;
  path: string;
  timestamp: number;
  crossTab?: boolean;
}

export const WASIT_DATA_MUTATED_EVENT = "wasit:data-mutated";
export const WASIT_SSE_DATA_EVENT = WASIT_DATA_MUTATED_EVENT;

const recentLocalPaths = new Map<string, number>();
const LOCAL_PATH_TTL = 3000;

function cleanStaleLocalPaths(): void {
  const now = Date.now();
  for (const [key, ts] of recentLocalPaths) {
    if (now - ts > LOCAL_PATH_TTL) recentLocalPaths.delete(key);
  }
}

/** Mark a local mutation path so the SSE listener ignores its echo. */
export function markLocalMutation(method: string, path: string): void {
  cleanStaleLocalPaths();
  recentLocalPaths.set(`${method}:${path}`, Date.now());
}

/** Check whether a mutation path was recently emitted locally. */
export function isRecentLocalMutation(method: string, path: string): boolean {
  cleanStaleLocalPaths();
  return recentLocalPaths.has(`${method}:${path}`);
}

/** Clear all tracked local mutation echoes. */
export function clearLocalMutations(): void {
  recentLocalPaths.clear();
}
