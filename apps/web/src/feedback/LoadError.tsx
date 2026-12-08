import { problemOf } from "../api/problem.ts";
import { Button, EmptyState } from "../design-system/index.ts";

/** Ladefehler statt einer leeren Liste, die nicht stimmt (Kapitel 7.3). */
export function LoadError({
  error,
  onRetry,
}: {
  readonly error: unknown;
  readonly onRetry: () => void;
}) {
  return (
    <EmptyState
      title="Konnte nicht geladen werden"
      text={problemOf(error)?.message ?? "Keine Verbindung zum Server."}
      action={<Button onClick={onRetry}>Erneut laden</Button>}
    />
  );
}
