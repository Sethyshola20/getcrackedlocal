import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCommands,
  filterCommands,
} from "../src/features/palette/model.ts";

const member = {
  user: { id: 1, name: "Ada Lovelace", email: "ada@example.com" },
  topics: [
    { id: "caching", name: "Caching", short: "cache", category: "Systems" },
    {
      id: "concurrency",
      name: "Go concurrency",
      short: "goroutines",
      category: "Languages",
    },
  ],
};
const guest = { user: null, topics: member.topics };

test("an empty query returns the full command list in order", () => {
  const commands = buildCommands(member);
  assert.deepEqual(filterCommands(commands, ""), commands);
  assert.deepEqual(filterCommands(commands, "   "), commands);
});

test("a label that starts with the query ranks above one that merely contains it", () => {
  const commands = [
    {
      id: "zen",
      label: "Zen mode",
      keywords: [],
      icon: "settings",
      kind: "navigate",
      to: "/",
    },
    {
      id: "mode",
      label: "Mode details",
      keywords: [],
      icon: "settings",
      kind: "navigate",
      to: "/mode",
    },
    {
      id: "focus",
      label: "Focus",
      keywords: ["mode"],
      icon: "search",
      kind: "search",
    },
  ];
  assert.deepEqual(
    filterCommands(commands, "mode").map((command) => command.id),
    ["mode", "zen", "focus"],
  );
});

test("matching is case-insensitive on labels and keywords", () => {
  const commands = buildCommands(member);
  assert.ok(
    filterCommands(commands, "PRACTICE").some(
      (command) => command.id === "practice",
    ),
  );
  // "goroutines" lives only in a topic's keywords.
  assert.deepEqual(
    filterCommands(commands, "Goroutines").map((command) => command.id),
    ["topic-concurrency"],
  );
});

test("keywords match even when the label does not contain the query", () => {
  const commands = [
    {
      id: "theme",
      label: "Toggle light/dark theme",
      keywords: ["appearance"],
      icon: "theme",
      kind: "theme",
    },
  ];
  assert.equal(filterCommands(commands, "appearance").length, 1);
  assert.equal(filterCommands(commands, "color").length, 0);
});

test("a query with no match returns an empty list", () => {
  assert.deepEqual(filterCommands(buildCommands(member), "zzzznope"), []);
});

test("equal-rank matches keep their original order", () => {
  // "ion" sits inside each label but starts none of them: every match is
  // the same rank (label includes), so the original order must survive.
  const commands = [
    { id: "fashion", label: "Fashion", keywords: [], icon: "library", kind: "navigate", to: "/a" },
    { id: "session", label: "Session actions", keywords: [], icon: "library", kind: "navigate", to: "/b" },
    { id: "region", label: "Region", keywords: [], icon: "library", kind: "navigate", to: "/c" },
  ];
  assert.deepEqual(
    filterCommands(commands, "ion").map((command) => command.id),
    ["fashion", "session", "region"],
  );
});

test("a signed-in user gets the due-review command, a guest does not", () => {
  const guestCommands = buildCommands(guest);
  const memberCommands = buildCommands(member);
  assert.equal(
    guestCommands.some((command) => command.id === "review-due"),
    false,
  );
  const due = memberCommands.find((command) => command.id === "review-due");
  assert.ok(due);
  assert.equal(due.topic, "due");
  // The theme command is honest for guests too.
  assert.ok(guestCommands.some((command) => command.id === "theme"));
});

test("every topic becomes a jump command to its filtered library view", () => {
  const commands = buildCommands(member);
  const topicCommands = commands.filter((command) =>
    command.id.startsWith("topic-"),
  );
  assert.equal(topicCommands.length, member.topics.length);
  for (const topic of member.topics) {
    const jump = topicCommands.find(
      (command) => command.id === `topic-${topic.id}`,
    );
    assert.equal(jump.to, `/questions?topic=${topic.id}`);
    assert.equal(jump.kind, "navigate");
  }
});

test("command ids are unique and every command has a label and icon", () => {
  const commands = buildCommands(member);
  assert.equal(new Set(commands.map((command) => command.id)).size, commands.length);
  for (const command of commands) {
    assert.ok(command.label.length > 0);
    assert.ok(command.icon.length > 0);
  }
});
