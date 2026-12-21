import { api } from "../../shared/api/client";
import type { RestoreCounts } from "./restore";
import type { ReviewPace } from "./pace";
export const settingsApi = {
  save: (preferences: {
    name: string;
    goal: number;
    timezone: string;
    reviewPace: ReviewPace;
  }) => api("/settings", { method: "PATCH", body: JSON.stringify(preferences) }),
  // restore posts an exported file's raw JSON; the body is sent verbatim so
  // the server decodes exactly what the export produced.
  restore: (payload: string) =>
    api<{ imported: RestoreCounts }>("/import", {
      method: "POST",
      body: payload,
    }),
};
