/** Words for the stage-1 exclusion reasons, shared by the results list and the History lines. */
const REASON_LABELS: Record<string, string> = {
  wrong_topic: 'Wrong topic',
  wrong_study_type: 'Wrong study type',
  duplicate: 'Duplicate',
  language: 'Language',
  inaccessible: "Can't access",
  other: 'Other',
  unspecified: 'No reason given',
}

/** Words for a stage-1 reason code; stage-2 free text (or any unknown value) renders as written. */
export function reasonLabel(code: string | null | undefined): string {
  if (code == null || code === '') return REASON_LABELS.unspecified
  return REASON_LABELS[code] ?? code
}
