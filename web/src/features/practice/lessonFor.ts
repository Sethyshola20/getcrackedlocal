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

// Single-pointer reverse index questionId → the FIRST lesson that teaches it.
// A question MAY be referenced by several lessons across courses (12 of the
// 360 catalog questions are): this index keeps the first in catalog order —
// the first course in the bootstrap's courses array, then the first lesson of
// that course that lists the question. Callers that want ONE pointer (a
// single next step) read it via lessonFor; callers that must show the
// complete map call lessonAllFor below instead. The bootstrap preserves the
// server's topics.json order, so catalog order — and therefore this "first"
// — is deterministic across clients.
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

// The one-pointer view over a prebuilt lessonIndex: the first entry in
// catalog order (i.e. lessonAllFor(courses, id)[0]), undefined on a miss.
export function lessonFor(
  index: Record<string, TaughtIn>,
  questionId: string,
): TaughtIn | undefined {
  return index[questionId];
}

// The complete map: EVERY lesson that teaches the question, in catalog order
// (bootstrap course order, then lesson order within each course), each entry
// carrying its own 1-based position within its course. Zero matches → an
// empty array. This is the honest replacement for the previous silent
// dedupe: when two lessons teach one question, both are returned instead of
// hiding the second behind an unmade "primary lesson" judgment — that call
// belongs to the reader, not to this function. Invariant:
// lessonFor(lessonIndex(courses), id) === lessonAllFor(courses, id)[0].
export function lessonAllFor(
  courses: Course[],
  questionId: string,
): TaughtIn[] {
  const all: TaughtIn[] = [];
  for (const course of courses) {
    course.lessons.forEach((lesson, position) => {
      // A lesson listing the same question twice still teaches it once.
      for (const listed of new Set(lesson.questionIds)) {
        if (listed !== questionId) continue;
        all.push({
          courseId: course.id,
          lessonId: lesson.id,
          lessonTitle: lesson.title,
          courseTitle: course.title,
          lessonIndex: position + 1,
        });
      }
    });
  }
  return all;
}
