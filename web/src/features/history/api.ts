import { api } from "../../shared/api/client";
import type { Attempt } from "../../entities/learning/model";

/** One keyset page of /api/attempts: a newest-first window, whether older
 * attempts remain, and the cursor to pass as `before` for the next page
 * (null once the walk is exhausted). */
export type AttemptHistory = {
  attempts: Attempt[];
  hasMore: boolean;
  nextCursor: string | null;
};

export const historyApi = {
  load: (before?: string, limit = 50): Promise<AttemptHistory> => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before) params.set("before", before);
    return api<AttemptHistory>(`/attempts?${params.toString()}`);
  },
};
