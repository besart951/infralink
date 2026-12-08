import { QueryClient } from "@tanstack/react-query";
import { problemOf } from "./api/problem.ts";

/** Fachfehler (4xx) werden nicht wiederholt; Netzfehler und 5xx bis zu zweimal. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failureCount, error) =>
          (problemOf(error)?.status ?? 500) >= 500 && failureCount < 2,
        refetchOnWindowFocus: false,
      },
    },
  });
}
