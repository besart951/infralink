// T-37. Läuft nur im internen Prüfnetz (monitor, Mailpit). Keine Sitzungen oder Links protokollieren.
import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";

const [, , controller, stage] = process.argv;
const api = "https://api.ilqa.localhost";
const web = "https://app.ilqa.localhost";
const mailbox = "http://mail:8025/api/v1/";
assert.equal(process.env.BETTER_AUTH_URL, api);
assert.equal(process.env.WEB_ORIGIN, web);
assert.match(controller, /^[a-f0-9-]{36}$/);
assert.ok(["before", "lost", "restored"].includes(stage));

async function send(url, expected, options) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(8000),
    redirect: "manual",
  });
  assert.equal(response.status, expected, new URL(url).pathname + " HTTP " + response.status);
  return response;
}

async function inbox(email) {
  const { messages } = await (await send(mailbox + "messages", 200)).json();
  return messages.filter((message) => message.To.some((to) => to.Address === email));
}

async function signIn(email) {
  const previous = new Set((await inbox(email)).map((message) => message.ID));
  await send(api + "/api/auth/sign-in/magic-link", 200, {
    method: "POST",
    headers: { Origin: web, "Content-Type": "application/json" },
    body: JSON.stringify({ email, callbackURL: web }),
  });
  for (let attempt = 0; attempt < 40; attempt++) {
    const mail = (await inbox(email)).find((item) => !previous.has(item.ID));
    if (!mail) {
      await pause(250);
      continue;
    }
    const { Text } = await (await send(mailbox + "message/" + mail.ID, 200)).json();
    const url = Text.split(/\r?\n/).find((line) =>
      line.startsWith(api + "/api/auth/magic-link/verify?"),
    );
    assert.ok(url, "Anmeldelink fehlt");
    const response = await send(url, 302);
    assert.ok(response.headers.get("location") === web + "/", "Anmeldung fehlgeschlagen");
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    assert.ok(cookie, "Sitzung fehlt");
    return cookie;
  }
  throw new Error("Testpostfach ohne neuen Anmeldelink");
}

const revisions = "/controllers/" + controller + "/revisions";
const comments = "/controllers/" + controller + "/comments";
async function access(role) {
  const cookie = await signIn(role + "-37@example.test");
  const tenants = await (
    await send(api + "/me/tenants", 200, { headers: { Cookie: cookie } })
  ).json();
  assert.equal(tenants.length, 1);
  const [tenant] = tenants;
  assert.equal(tenant.tenantName, "Wiederanlauf T-37");
  assert.equal(tenant.companyType, role === "owner" ? "owner" : "planner");
  assert.equal(tenant.isAdmin, role === "owner");
  const headers = { Cookie: cookie, Origin: web, "X-Tenant-Id": tenant.tenantId };
  return {
    get: async (path) => (await send(api + path, 200, { headers })).json(),
    comment: async (text, status) => {
      await send(api + comments, status, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
    },
  };
}

async function check() {
  assert.match(await (await send(web, 200)).text(), /id="root"/);
  assert.equal((await (await send(api + "/ready", 200)).json()).status, "ok");
  await send(api + "/me/tenants", 401);
  const editor = await access("owner");
  const saved = "T-37 gesichert";
  const lost = "T-37 nach der Sicherung";
  if (stage === "lost") {
    await editor.comment(lost, 201);
    assert.deepEqual((await editor.get(comments)).map((item) => item.text).sort(), [saved, lost]);
    return;
  }
  const reader = await access("reader");
  await reader.comment("Unzulässiger Schreibversuch", 403);
  if (stage === "before") {
    await editor.comment(saved, 201);
  }
  assert.deepEqual(
    (await reader.get(comments)).map((item) => item.text),
    [saved],
  );
  const history = await reader.get(revisions);
  assert.equal(history.length, 1);
  const [revision] = history;
  assert.equal(revision.name, "Rev. A Probe");
  assert.equal(revision.objectCount, 1);
  const exported = await editor.get("/revisions/" + revision.id + "/export.csv");
  assert.match(
    exported.content,
    /B015_228_2111_AAA_R03Tem01;B015_228_2111_AAA_R03Tem01_AI01;AI;1;Wiederanlauf;/,
  );
  const checksum = createHash("sha256").update(JSON.stringify({ history, exported })).digest("hex");
  if (stage === "restored") {
    const restored = "T-37 wieder erreichbar";
    await editor.comment(restored, 201);
    assert.deepEqual((await reader.get(comments)).map((item) => item.text).sort(), [
      saved,
      restored,
    ]);
  }
  process.stdout.write(checksum + "\n");
}

await check();
