import { parseStoredJSON, tabStorage } from "../../shared/storage/browser.ts";

export const EXAM_KEY = "understack-session-exam";
export type ExamState = {
  deadline: number;
  limitMinutes: number;
  total: number;
  expired?: boolean;
};

function writeExam(state: ExamState): boolean {
  return tabStorage.write(EXAM_KEY, JSON.stringify(state));
}

export function readExam(): ExamState | null {
  const stored = parseStoredJSON(tabStorage.read(EXAM_KEY));
  if (!stored || typeof stored !== "object" || Array.isArray(stored))
    return null;
  const { deadline, limitMinutes, total, expired } = stored as Record<
    string,
    unknown
  >;
  if (typeof deadline !== "number" || !Number.isFinite(deadline)) return null;
  return {
    deadline,
    limitMinutes: typeof limitMinutes === "number" ? limitMinutes : 0,
    total: typeof total === "number" ? total : 0,
    expired: expired === true,
  };
}

export function startExam(
  deadline: number,
  limitMinutes: number,
  total: number,
): boolean {
  return writeExam({ deadline, limitMinutes, total });
}

export function markExamExpired(): boolean {
  const exam = readExam();
  if (!exam || exam.expired) return false;
  return writeExam({ ...exam, expired: true });
}

export function clearExam(): boolean {
  return tabStorage.remove(EXAM_KEY);
}
export function readSession() {
  const storedIDs = parseStoredJSON(tabStorage.read("understack-session"));
  const storedResults = parseStoredJSON(
    tabStorage.read("understack-session-results"),
  );
  const ids = Array.isArray(storedIDs)
    ? storedIDs.filter((id): id is string => typeof id === "string")
    : [];
  const results: Record<string, number> =
    storedResults &&
    typeof storedResults === "object" &&
    !Array.isArray(storedResults)
      ? Object.fromEntries(
          Object.entries(storedResults).filter(
            (entry): entry is [string, number] =>
              typeof entry[1] === "number" &&
              Number.isFinite(entry[1]) &&
              entry[1] >= 0 &&
              entry[1] <= 100,
          ),
        )
      : {};
  return { ids, results };
}
export function startSession(ids: string[]): boolean {
  clearExam();
  const saved = tabStorage.write("understack-session", JSON.stringify(ids));
  const reset = tabStorage.write("understack-session-results", "{}");
  return saved && reset;
}
export function rememberSessionResult(id: string, score: number) {
  if (!Number.isFinite(score) || score < 0 || score > 100) return;
  const { results } = readSession();
  tabStorage.write(
    "understack-session-results",
    JSON.stringify({ ...results, [id]: score }),
  );
}
