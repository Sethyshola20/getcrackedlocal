import type { Reference } from "../curriculum/model";

// Mastery = a best score of at least this value. One definition for the
// library filter, the progress page and the knowledge map.
export const MASTERY_SCORE = 80;

export type Progress = {
  questionId: string;
  attempts: number;
  bestScore: number;
  lastScore: number;
  dueAt: string;
  interval: number;
  bookmarked: boolean;
};
export type Note = {
  body: string;
  updatedAt: string;
};
export type Attempt = {
  id: number;
  questionId: string;
  title: string;
  topic: string;
  answer: string;
  choices: number[];
  score: number;
  createdAt: string;
  elapsedSeconds: number;
  criteria: boolean[];
};
export type Feedback = {
  attemptId: number;
  score: number;
  autoGraded: boolean;
  solution: string;
  rubric: string[];
  correct: number[] | null;
  expected: string;
  followUp: string;
  references: Reference[];
};
