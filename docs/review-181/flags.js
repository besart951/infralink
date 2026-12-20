async (page) => {
  page.setDefaultTimeout(5000);

  const device = {
    id: "d",
    name: "TEST_228_2111_BAA_R03Vtl14",
    plantId: "p",
    plantCode: 2111,
    systemPart: "R03",
    apparatus: "Vtl",
    position: 14,
    version: 1,
    templateLabel: "Ventil",
    templateVersion: 1,
    latestTemplateVersion: null,
    textIndividual: "Nord",
    objectCount: 4,
    lockedBy: null,
    placeholderValues: {},
    enabledOptionals: ["AV01"],
    specification: {},
  };
  const objects = ["Vorlauf", "Rücklauf", "Stellung", "Sollwert"].map((textFix, i) => ({
    id: "o" + i,
    fieldDeviceId: "d",
    version: 1,
    type: "AV",
    address: i + 1,
    objectName: device.name + "_AV0" + (i + 1),
    description: "Ventil Nord " + textFix,
    textFix,
    textIndividual: "Nord",
    responsibility: i === 0 ? "U" : "P",
    hwPoints: { AO: 1 },
    overrides:
      i === 0 ? ["textFix", "stateText", "notificationClass", "gmsVisible", "alarmDefinition"] : [],
    notificationClass: 123,
    stateText: "Aus; Ein",
    alarmDefinition: i === 0 ? "Frostschutz aktiv" : null,
    gmsVisible: true,
    bmk: null,
    remark: null,
    origin: i === 1 ? "custom" : "template",
  }));
  const counts = { fieldDevices: 1, objects: 4 };
  const canEdit = ["structure", "p-object", "u-object", "execution-data"];
  const responses = {
    "/api/auth/get-session": {
      user: { id: "u", name: "Testkonto", email: "test@example.org" },
      session: { userId: "u" },
    },
    "/me/tenants": [{ tenantId: "t", tenantName: "Beispiel" }],
    "/me/account": { code: "TEST", effectiveCode: "TEST" },
    "/building-groups": [{ id: "g", number: 228, name: "Testgebäude", counts }],
    "/building-groups/g/cabinets": [{ id: "b", number: "228 1111", name: "Zentrale", counts }],
    "/cabinets/b": {
      name: "Testanlage",
      controllers: [
        {
          letter: "B",
          id: "c",
          plantIds: ["p"],
          plantCounts: [{ plantId: "p", ...counts }],
          description: "Testanlage",
          counts,
        },
      ],
      plants: [{ id: "p", code: 2111, name: "Lüftung", counts }],
    },
    "/projects": [],
    "/catalog": {
      version: { label: "Beispiel" },
      templates: [
        {
          pattern: "AaaVtlNN",
          title: "Ventil",
          category: "Ventil",
          objects: [{ type: "AV", address: 1, textFix: "Vorlauf" }],
        },
      ],
    },
    "/controllers/c/review": {
      controller: { id: "c", version: 1, status: "draft" },
      findings: [],
      actions: [],
      deviations: [],
      revisions: [],
      canConfirm: false,
      canConfirmTemplates: false,
      openComments: 0,
      projectTemplates: [],
    },
    "/controllers/c/field-devices": { devices: [device], canEdit },
    "/field-devices/d": {
      device,
      objects,
      canEdit,
      templateValues: {
        AV01: {
          textFix: "Stellsignal",
          stateText: "Geschlossen; Offen",
          notificationClass: 98,
          gmsVisible: false,
          alarmDefinition: null,
        },
      },
      optionals: [{ address: "AV01", textFix: "Stellsignal", group: "(Optional Test)" }],
      findings: [],
      openPlaceholders: [],
      update: null,
    },
  };

  responses["/controllers/c/objects"] = { total: 4, rows: objects };
  const calls = [],
    errors = [];
  let deny = false;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.routeWebSocket("**/realtime**", () => {});
  await page.route("http://localhost:3000/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    if (deny && path === "/field-devices/d")
      return route.fulfill({
        status: 403,
        json: { code: "FORBIDDEN", message: "Vergleich nicht erlaubt." },
      });
    const json = responses[path];
    return json ? route.fulfill({ json }) : route.abort();
  });
  const assert = (ok, reason) => {
    if (!ok) throw Error(reason + " " + JSON.stringify({ calls, errors }));
  };
  const deviceCalls = () => calls.filter((path) => path === "/field-devices/d").length;
  const url = "http://localhost:5195/m/t/anlagen/228/1111/BAA";
  const key = (k) => page.keyboard.press(k);
  const nc = page.locator("input[aria-label^='Meldeklasse']").first();
  const hint = page.locator(".app-flag-hint:popover-open");
  const details = page.getByRole("button", { name: /Details zu .*AV01/ });
  const dialog = page.locator("dialog[open]");
  const expand = () => page.getByText("R03Vtl14", { exact: true }).click();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(url);
  await expand();

  const optional = page.getByRole("switch", { name: "Optionales Objekt AV01" });
  await optional.click();
  assert(
    await details.evaluate(
      (el) =>
        el.closest("tr").dataset.off === "true" &&
        getComputedStyle(el.closest("td")).opacity === "1",
    ),
    "Details weiterhin lesbar",
  );
  await details.click();
  await dialog.waitFor();
  assert(
    await dialog
      .locator("td")
      .evaluateAll(
        (nodes) => nodes.length > 0 && nodes.every((n) => getComputedStyle(n).opacity === "1"),
      ),
    "Vorlage und Istwerte lesbar",
  );
  await dialog.getByRole("button", { name: "Zurück zur Liste" }).click();
  await dialog.waitFor({ state: "hidden" });
  await optional.click();
  await nc.fill("124");
  await details.getByText("Abw.", { exact: true }).hover();
  await hint.waitFor();

  const contents = await hint.innerText();
  assert(
    ["U · Unternehmer", "AO · Analogausgang", "ALM · Alarmdefinition", "Abw. · Werte"].every((t) =>
      contents.includes(t),
    ),
    "kurzhilfe",
  );
  assert((await hint.locator("button,a,input,[tabindex]").count()) === 0, "rein informativ");
  await hint.hover();
  await page.waitForTimeout(550);
  assert(await hint.isVisible(), "beim Überfahren offen");
  await page.screenshot({ path: "flags-hover.png" });
  await key("Escape");
  await hint.waitFor({ state: "hidden" });
  assert((await nc.inputValue()) === "124", "Entwurf bei Escape");
  await page.mouse.move(10, 70);
  await nc.focus();
  await key("Tab");
  await hint.waitFor();
  assert(await details.evaluate((el) => el === document.activeElement), "Fokus");
  await key("Enter");
  await dialog.waitFor();
  const compare = async () => {
    const rows = await dialog
      .locator("table > tbody > tr")
      .evaluateAll((nodes) => nodes.map((n) => [...n.cells].map((c) => c.textContent)));
    assert(
      rows.length === 5 &&
        rows[2].join(",") === "Meldeklasse,98,123" &&
        rows[3].join(",") === "GMS sichtbar,Nein,Ja" &&
        rows[4].join(",") === "Alarm/Definition,Leer,Frostschutz aktiv",
      "Vergleich",
    );
    assert(
      await dialog.evaluate((el) =>
        [el, ...el.querySelectorAll("th,td,.il-dialog-body,.app-flag-details")].every(
          (e) => e.scrollWidth <= e.clientWidth + 1,
        ),
      ),
      "Vergleich lesbar",
    );
  };
  await compare();
  await page.screenshot({ path: "flags-detail.png" });
  await key("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert(await details.evaluate((el) => el === document.activeElement), "Fokus zurück");
  assert(
    (await nc.inputValue()) === "124" && deviceCalls() === 1,
    "gespeicherte Daten, Entwurf und keine Folgeabrufe",
  );

  const edit = page.getByRole("button", { name: /Texte, GMS, Bemerkung und BMK .*AV01/ });
  await edit.click();
  const editor = page.getByRole("group", { name: /Objekt bearbeiten .*AV01/ });
  const input = editor.getByRole("textbox").first();
  await input.fill("Testentwurf");
  await details.hover();
  await hint.waitFor();
  await key("Escape");
  await hint.waitFor({ state: "hidden" });
  assert(
    (await editor.isVisible()) && (await input.inputValue()) === "Testentwurf",
    "Editor und Eingabe bei Escape",
  );
  await page.mouse.move(10, 70);
  await key("Escape");
  await editor.waitFor({ state: "hidden" });
  const search = page.locator("main input[type=search]").first();
  await search.fill("Vtl");
  await key("Enter");
  const hit = page.getByRole("button", { name: /^Öffnen .*R03Vtl14_AV01/ });
  await hit.click();
  const back = page.getByRole("button", { name: "Zurück zu den Treffern" });
  await back.waitFor();
  await nc.focus();
  await details.hover();
  await hint.waitFor();
  await key("Escape");
  await hint.waitFor({ state: "hidden" });
  assert((await back.isVisible()) && (await nc.inputValue()) === "124", "Escape zuerst Hilfe");
  await page.mouse.move(10, 70);
  await key("Escape");
  await hit.waitFor();
  assert((await nc.inputValue()) === "124", "Entwurf bei Rückkehr");
  await page.getByRole("button", { name: "Verwerfen", exact: true }).click();
  await dialog.waitFor();

  await dialog.getByRole("button", { name: "Alle Änderungen verwerfen" }).click();
  await dialog.waitFor({ state: "hidden" });
  canEdit.splice(0);
  const count = deviceCalls();
  await page.goto(url + "?q=Vtl");
  await hit.waitFor();
  const result = page.getByRole("region", { name: "Gefilterte Objekte" });
  const resultHelp = (i) =>
    result.getByRole("button", { name: new RegExp("Details zu .*AV0" + i) });
  await resultHelp(2).click();
  await dialog.waitFor();
  assert(
    (await dialog.innerText()).includes("Eigenes Objekt ohne Vorlage") &&
      (await dialog.locator("table").count()) === 0,
    "eigenes Objekt",
  );
  await key("Escape");
  await dialog.waitFor({ state: "hidden" });
  await resultHelp(1).hover();
  await hint.waitFor();
  assert(deviceCalls() === count, "Kein Detailabruf beim Filtern und Hover");
  await resultHelp(1).click();
  await dialog.locator("table").waitFor();
  await compare();
  assert(deviceCalls() === count + 1, "genau ein Vergleichsabruf");
  await key("Escape");
  await dialog.waitFor({ state: "hidden" });
  deny = true;
  await page.goto(url + "?q=Vtl");
  await resultHelp(1).click();
  await dialog.getByRole("alert").waitFor();
  assert((await dialog.locator("table").count()) === 0, "kein Vergleich ohne Rechte");
  deny = false;
  await dialog.getByRole("button", { name: "Erneut laden" }).click();
  await dialog.locator("table").waitFor();
  await compare();
  await key("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 390, height: 844 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await page.goto(url);
  await expand();
  await details.scrollIntoViewIfNeeded();
  const rect = await details.boundingBox();
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }],
  });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await dialog.waitFor();
  await compare();
  assert(
    (await page.locator(".app-device-body input:enabled:not([readonly])").count()) === 0,
    "nur lesend",
  );
  await page.waitForTimeout(550);
  await page.screenshot({ path: "flags-touch.png" });
  await dialog.getByRole("button", { name: "Zurück zur Liste" }).click();
  await optional.click();
  assert(
    (await optional.isChecked()) &&
      (await page.getByRole("button", { name: /Alle speichern/ }).isDisabled()),
    "Option bleibt unverändert",
  );
  await cdp.detach();
  assert(!errors.length && calls.every((p) => responses[p]), "Browserfehler oder unbekannte API");
  return {
    chrome: await page.evaluate(() => navigator.userAgent),
    deviceCalls: deviceCalls(),
    errors,
  };
}
