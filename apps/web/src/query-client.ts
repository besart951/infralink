import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { problemOf } from "./api/problem.ts";
import { sessionQuery } from "./api/queries.ts";

/**
 * Fachfehler (4xx) werden nicht wiederholt; Netzfehler und 5xx bis zu zweimal. Eine Antwort 401 heisst: die
 * Sitzung ist abgelaufen oder anderswo beendet. Dann gilt niemand mehr als angemeldet, der Cache wird geleert
 * und `onSignedOut` führt zur Anmeldung, statt leere Listen zu zeigen.
 */
export function createQueryClient(onSignedOut: () => void): QueryClient {
  function handle(error: unknown) {
    if (
      problemOf(error)?.status === 401 &&
      queryClient.getQueryData(sessionQuery.queryKey) !== null
    ) {
      queryClient.clear();
      queryClient.setQueryData(sessionQuery.queryKey, null);
      onSignedOut();
    }
  }
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: handle }),
    mutationCache: new MutationCache({ onError: handle }),
    defaultOptions: {
      queries: {
        retry: (failureCount, error) =>
          (problemOf(error)?.status ?? 500) >= 500 && failureCount < 2,
        refetchOnWindowFocus: false,
      },
    },
  });
  return queryClient;
}
