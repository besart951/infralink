/** Werte im Audit-Log: was Fachfelder enthalten, als JSON speicherbar (FA-704). */
type AuditValue = string | number | boolean | null | ReadonlyArray<string>;
export type AuditValues = Readonly<Record<string, AuditValue>>;
