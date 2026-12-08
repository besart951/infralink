/** Wer schreibt, für Outbox und Audit-Log (FA-704). */
export type Actor = { readonly tenantId: string; readonly actorId: string | undefined };
