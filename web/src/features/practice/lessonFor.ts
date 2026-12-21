import type { Course } from "../../entities/curriculum/model";

// "Taught in": the reverse of Lesson.questionIds. Lesson bodies never reach
// the client (docs/architecture.md wire contract), but questionIds do, so a
// question's lesson is resolvable purely from data.courses — no server
// round-trip, no new endpoint.
export type TaughtIn = {
  courseId: string;
  lessonId: string;
  lessonTitle: string;
  courseTitle: string;
  // 1-based position of the lesson within its course's lessons list.
  lessonIndex: number;
};

// Reverse index questionId → where it is taught. A question MAY be referenced
// by several lessons across courses (12 of the 360 catalog questions are).
// The honest rule is "first in catalog order": the first course in the
// bootstrap's courses array, then the first lesson of that course that lists
// the question, wins — and only that one is kept, so the UI shows a single
// pointer, never a bibliography. The bootstrap preserves the server's
// topics.json order, so this is deterministic across clients.
export function lessonIndex(courses: Course[]): Record<string, TaughtIn> {
  const index: Record<string, TaughtIn> = {};
  for (const course of courses) {
    course.lessons.forEach((lesson, position) => {
      for (const questionId of lesson.questionIds) {
        if (index[questionId]) continue; // first in catalog order wins
        index[questionId] = {
          courseId: course.id,
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          courseTitle: course.title,
          lessonIndex: position + 1,
        };
      }
    });
  }
  return index;
}

export function lessonFor(
  index: Record<string, TaughtIn>,
  questionId: string,
): TaughtIn | undefined {
  return index[questionId];
}
