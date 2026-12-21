import { api } from "../../shared/api/client";
import type { ReviewPace } from "./pace";
export const settingsApi = {
  save: (preferences: {
    name: string;
    goal: number;
    timezone: string;
    reviewPace: ReviewPace;
  }) => api("/settings", { method: "PATCH", body: JSON.stringify(preferences) }),
};
