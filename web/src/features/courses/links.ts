// Canonical route builders for the courses feature. Every caller deep-links
// through these helpers so the URL shape lives in exactly one place; ids are
// always percent-encoded (slug ids today, safety tomorrow).
export const courseUrl = (courseId: string) =>
  `/courses/${encodeURIComponent(courseId)}`;

export const lessonUrl = (courseId: string, lessonId: string) =>
  `${courseUrl(courseId)}?lesson=${encodeURIComponent(lessonId)}`;
