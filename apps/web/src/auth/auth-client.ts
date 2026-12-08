import { magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { API_URL } from "../config.ts";

/**
 * Client von Better Auth für Anmeldung und Sitzung. Die Anmelde-Endpunkte gehören zu Better Auth und stehen nicht
 * im OpenAPI-Client (ADR 0003); alle Fachdaten laufen über `@infralink/api-client`.
 */
export const authClient = createAuthClient({ baseURL: API_URL, plugins: [magicLinkClient()] });
