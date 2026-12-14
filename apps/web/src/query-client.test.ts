import { beforeEach, expect, test, vi } from "vite-plus/test";
import { sessionQuery, verifyDraftSession } from "./api/queries.ts";
import { createQueryClient } from "./query-client.ts";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("./auth/auth-client.ts", () => ({ authClient: { getSession } }));

const dates = { createdAt: new Date(), updatedAt: new Date() };
const signedIn = {
  user: { id: "u1", name: "Testkonto", email: "test@example.org", emailVerified: true, ...dates },
  session: { id: "s1", userId: "u1", expiresAt: new Date(), token: "test", ...dates },
};
const list = ["tenant", "t", "devices", "BAA"];
function setup() {
  const signOut = vi.fn();
  const client = createQueryClient(signOut);
  client.setQueryData(sessionQuery.queryKey, signedIn);
  client.setQueryData(list, ["R03Vtl14"]);
  return { client, signOut };
}
beforeEach(() => {
  getSession.mockReset();
});

test("FA-554: Ein zuvor ersetzter Sitzungscache erlaubt keine Übernahme", async () => {
  const { client } = setup();
  client.setQueryData(sessionQuery.queryKey, {
    ...signedIn,
    session: { ...signedIn.session, id: "other" },
  });
  await expect(verifyDraftSession(client, signedIn)).rejects.toMatchObject({
    problem: { status: 401 },
  });
  expect(getSession).not.toHaveBeenCalled();
  client.clear();
});

test("FA-103: Ein Gast ohne Sitzung bekommt keine Meldung über einen Entwurfsverlust", async () => {
  const signOut = vi.fn();
  const client = createQueryClient(signOut);
  getSession.mockResolvedValue({ data: null, error: { status: 401 } });
  await expect(client.fetchQuery(sessionQuery)).resolves.toBeNull();
  expect(signOut).not.toHaveBeenCalled();
  client.clear();
});

test.each([
  ["Sitzungsende", null],
  ["erneute Anmeldung", { ...signedIn, session: { ...signedIn.session, id: "s2" } }],
  ["Kontowechsel", { user: { id: "u2" }, session: { id: "s2", userId: "u2" } }],
])("FA-554, FA-708: %s trennt den Entwurf auch bei frischem Cache", async (_, data) => {
  const { client, signOut } = setup();
  getSession.mockResolvedValue({ data, error: null });
  await expect(verifyDraftSession(client, signedIn)).rejects.toMatchObject({
    problem: { status: 401 },
  });
  expect(client.getQueryData(list)).toBeUndefined();
  expect(client.getQueryData(sessionQuery.queryKey)).toBeNull();
  expect(signOut).toHaveBeenCalledOnce();
});
test("FA-554: Ausfall sperrt die Übernahme, bis dieselbe Sitzung wieder bestätigt ist", async () => {
  const { client, signOut } = setup();
  getSession
    .mockResolvedValueOnce({ data: null, error: { status: 503 } })
    .mockResolvedValueOnce({ data: signedIn, error: null });
  await expect(verifyDraftSession(client, signedIn)).rejects.toMatchObject({
    problem: { status: 503 },
  });
  expect(client.getQueryData(list)).toEqual(["R03Vtl14"]);
  await verifyDraftSession(client, signedIn);
  expect(getSession).toHaveBeenCalledTimes(2);
  expect(signOut).not.toHaveBeenCalled();
  client.clear();
});
