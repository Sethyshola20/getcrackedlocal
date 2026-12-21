export function reflectionScore(criteria: boolean[]): number {
  return criteria.length
    ? Math.round((criteria.filter(Boolean).length / criteria.length) * 100)
    : 0;
}

// One definition of what choosing an option means, shared by the option
// labels (click/keyboard) so shortcuts and clicks cannot drift apart.
export function applyChoiceSelection(
  choices: number[],
  index: number,
  multiSelect: boolean,
): number[] {
  if (!multiSelect) return [index];
  return choices.includes(index)
    ? choices.filter((c) => c !== index)
    : [...choices, index];
}
