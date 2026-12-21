import type { Bootstrap } from "../workspace/model";
import { courseUrl } from "../courses/links.ts";

/** Icon name resolved to a lucide component by the palette UI (kept as a
 * plain string so this module stays pure and unit-testable in node). */
export type CommandIcon =
  | "play"
  | "rotate"
  | "timer"
  | "search"
  | "overview"
  | "library"
  | "paths"
  | "courses"
  | "review"
  | "history"
  | "progress"
  | "settings"
  | "theme";

export type Command = {
  id: string;
  label: string;
  /** Extra search terms beyond the label; never shown. */
  keywords: string[];
  icon: CommandIcon;
  kind: "session" | "navigate" | "search" | "theme";
  /** Session focus topic; empty string means "a bit of everything". */
  topic?: string;
  /** Destination path for kind "navigate". */
  to?: string;
};

/**
 * Rank a command against an already-lowercased query.
 * 0 = the label starts with the query, 1 = the label contains it,
 * 2 = only a keyword matches. Lower ranks first.
 */
function rank(command: Command, query: string): number {
  const label = command.label.toLowerCase();
  if (label.startsWith(query)) return 0;
  if (label.includes(query)) return 1;
  return 2;
}

/**
 * Filter commands by a free-text query: case-insensitive substring over the
 * label and keywords. An empty (or whitespace-only) query returns the full
 * list in its original order. Matches sort by rank (startsWith > label
 * includes > keyword only), ties keep the original order.
 */
export function filterCommands(commands: Command[], query: string): Command[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands.slice();
  const ranked: { order: number; rank: number; command: Command }[] = [];
  for (let order = 0; order < commands.length; order++) {
    const command = commands[order];
    const haystack = `${command.label} ${command.keywords.join(" ")}`.toLowerCase();
    if (!haystack.includes(q)) continue;
    ranked.push({ order, rank: rank(command, q), command });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map((entry) => entry.command);
}

/**
 * The palette's action list for the current workspace snapshot. Guests get a
 * smaller, honest set: no "Review due questions" (a review queue needs an
 * account, like the library CTA). Topics appear only when data is loaded.
 */
export function buildCommands(data: Bootstrap): Command[] {
  const signedIn = data.user !== null;
  const commands: Command[] = [
    {
      id: "practice",
      label: "Practice a session",
      keywords: ["practice", "session", "drill", "start", "questions"],
      icon: "play",
      kind: "session",
      topic: "",
    },
  ];
  if (signedIn)
    commands.push({
      id: "review-due",
      label: "Review due questions",
      keywords: ["review", "due", "spaced", "repetition", "revision"],
      icon: "rotate",
      kind: "session",
      topic: "due",
    });
  commands.push(
    {
      id: "exam",
      label: "Start an exam",
      keywords: ["exam", "timed", "mock", "test", "clock"],
      icon: "timer",
      kind: "session",
      topic: "",
    },
    {
      id: "search",
      label: "Search the library",
      keywords: ["search", "find", "lookup", "query", "questions"],
      icon: "search",
      kind: "search",
    },
    {
      id: "nav-overview",
      label: "Overview",
      keywords: ["overview", "home", "dashboard"],
      icon: "overview",
      kind: "navigate",
      to: "/",
    },
    {
      id: "nav-library",
      label: "Question library",
      keywords: ["library", "questions", "browse", "topics"],
      icon: "library",
      kind: "navigate",
      to: "/questions",
    },
    {
      id: "nav-paths",
      label: "Learning paths",
      keywords: ["paths", "roadmap", "curriculum"],
      icon: "paths",
      kind: "navigate",
      to: "/paths",
    },
    {
      id: "nav-courses",
      label: "Courses",
      keywords: ["courses", "lessons", "modules"],
      icon: "courses",
      kind: "navigate",
      to: "/courses",
    },
    {
      id: "nav-review",
      label: "Review queue",
      keywords: ["review", "queue", "spaced", "due"],
      icon: "review",
      kind: "navigate",
      to: "/review",
    },
    {
      id: "nav-history",
      label: "Session history",
      keywords: ["history", "log", "past", "sessions"],
      icon: "history",
      kind: "navigate",
      to: "/history",
    },
    {
      id: "nav-progress",
      label: "My progress",
      keywords: ["progress", "stats", "mastery", "xp"],
      icon: "progress",
      kind: "navigate",
      to: "/progress",
    },
    {
      id: "nav-settings",
      label: "Settings",
      keywords: ["settings", "preferences", "options", "config"],
      icon: "settings",
      kind: "navigate",
      to: "/settings",
    },
  );
  for (const topic of data.topics)
    commands.push({
      id: `topic-${topic.id}`,
      label: topic.name,
      keywords: [topic.name, topic.short, topic.category]
        .map((part) => part.toLowerCase()),
      icon: "library",
      kind: "navigate",
      to: `/questions?topic=${topic.id}`,
    });
  // Courses sit directly after topics: both are content-entry jumps that
  // trail the generic nav pages, and the ordering follows the product's
  // drill-first stance — topics (practice entry) before courses
  // (curriculum entry). The loop is the guard: no courses → no actions.
  for (const course of data.courses)
    commands.push({
      id: `course-${course.id}`,
      label: course.title,
      keywords: [course.title, course.topic].map((part) =>
        part.toLowerCase(),
      ),
      icon: "courses",
      kind: "navigate",
      to: courseUrl(course.id),
    });
  commands.push({
    id: "theme",
    label: "Toggle light/dark theme",
    keywords: ["theme", "dark", "light", "appearance", "mode"],
    icon: "theme",
    kind: "theme",
  });
  return commands;
}
