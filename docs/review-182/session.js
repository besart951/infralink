async (tab) => {
  const context = await tab.context().browser().newContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);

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
      enabledOptionals: [],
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
      responsibility: "P",
      hwPoints: { AO: 1 },
      overrides: i === 0 ? ["textFix", "stateText", "notificationClass"] : [],
      notificationClass: 123,
      stateText: "Aus; Ein",
      alarmDefinition: null,
      gmsVisible: true,
      bmk: null,
      remark: null,
      origin: "template",
    }));
    const counts = { fieldDevices: 2, objects: 8 };
    const canEdit = ["structure", "p-object", "execution-data"];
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
          AV01: { textFix: "Stellsignal", stateText: "Geschlossen; Offen", notificationClass: 98 },
        },
        optionals: [],
        findings: [],
        openPlaceholders: [],
        update: null,
      },
    };

    const secondDevice = {
      ...device,
      id: "d2",
      position: 15,
      name: device.name.replace("Vtl14", "Vtl15"),
    };
    responses["/controllers/c/field-devices"].devices.push(secondDevice);
    responses["/field-devices/d2"] = {
      ...responses["/field-devices/d"],
      device: secondDevice,
      objects: objects.map((o) => ({
        ...o,
        id: o.id + "b",
        fieldDeviceId: "d2",
        objectName: o.objectName.replace("Vtl14", "Vtl15"),
      })),
    };

    const calls = [],
      writes = [],
      errors = [];
    const sessionPath = "/api/auth/get-session";
    const signedIn = (id) => ({
      user: { id, name: "Testkonto " + id, email: id + "@example.org" },
      session: { id: "s-" + id, userId: id },
    });
    let session = signedIn("a");
    let outage = false;
    let unauthorized = false;
    let switchAfterWrite = false;
    responses["/controllers/c/objects"] = { total: objects.length, rows: objects };
    let logout = 0;
    const sessionRequestCount = () => calls.filter((p) => p === sessionPath).length;
    const assert = (ok, msg) => {
      if (!ok) throw Error(msg + " " + JSON.stringify({ writes, errors, calls: calls.slice(-12) }));
    };
    page.on("pageerror", (err) => errors.push(err.message));
    await page.routeWebSocket("**/realtime**", () => {});
    await page.route("http://localhost:3000/**", (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      calls.push(path);
      if (path === sessionPath)
        return outage
          ? route.fulfill({ status: 503, json: { message: "Testunterbruch" } })
          : route.fulfill({ contentType: "application/json", body: JSON.stringify(session) });
      if (path === "/api/auth/sign-out") {
        logout++;
        session = null;
        return route.fulfill({ json: { success: true } });
      }
      if (req.method() === "PUT" && path === "/field-devices/d") {
        const data = req.postDataJSON();
        writes.push(data);
        if (unauthorized)
          return route.fulfill({
            status: 401,
            json: { code: "UNAUTHORIZED", message: "Sitzung abgelaufen" },
          });
        objects[0].textFix = data.objectValues.AV01.textFix;
        device.version++;
        if (switchAfterWrite) session = signedIn("z");
        return route.fulfill({ json: { version: device.version } });
      }
      if (req.method() !== "GET" || !responses[path]) {
        errors.push(req.method() + " " + path);
        return route.abort();
      }
      return route.fulfill({ json: responses[path] });
    });
    const url = "http://localhost:5195/m/t/anlagen/228/1111/BAA";
    const button = (name) => page.getByRole("button", { name, exact: true });
    const edit = page.locator("input[aria-label^='Text fix']").first();
    const status = page.locator("main .il-draft-status").first();
    const dialog = page.locator("dialog[open]").last();
    const save = page.getByRole("button", { name: /Alle speichern/ });
    const start = async () => {
      await page.goto(url);
      await page.getByText("R03Vtl14", { exact: true }).click();
      await edit.waitFor();
    };
    const marker = "Entwurf-XY-182";
    const storage = async () =>
      page.evaluate(async () => ({
        local: { ...localStorage },
        tab: { ...sessionStorage },
        db: await indexedDB.databases(),
        cache: await caches.keys(),
      }));
    await page.setViewportSize({ width: 1366, height: 768 });
    await start();
    const baseline = await storage();
    const top = (await edit.boundingBox()).y;
    await edit.fill(marker);
    await status.filter({ hasText: "1 Feld ungespeichert" }).waitFor();
    assert(
      (await status.innerText()).includes("nur in diesem Tab") && (await status.isVisible()),
      "Speichergrenze",
    );
    assert(
      JSON.stringify(await storage()) === JSON.stringify(baseline) && writes.length === 0,
      "keine Ablage oder Autosave",
    );
    await page.screenshot({ path: "tab-draft.png" });

    await page.emulateMedia({ colorScheme: "dark" });
    for (const width of [390, 320, 683, 1366, 1920]) {
      await page.setViewportSize({ width, height: 844 });
      await status.scrollIntoViewIfNeeded();
      assert(
        await status.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.getBoundingClientRect().right <= window.innerWidth,
        ),
        "Status vollständig sichtbar",
      );
      if (width === 390) await page.screenshot({ path: "tab-narrow.png" });
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.emulateMedia({ colorScheme: "light" });

    assert(top === (await edit.boundingBox()).y, "ruhige Eingabe");
    await button("Spezifikation R03Vtl14").click();
    await dialog.getByText(/zuerst die Änderungen an diesem Feldgerät/).waitFor();
    assert((await dialog.getByRole("textbox").count()) === 0, "eigener Entwurf schützt das Gerät");
    await page.keyboard.press("Escape");
    await button("Spezifikation R03Vtl15").click();
    const spec = dialog.getByRole("textbox").first();
    const initial = (await spec.boundingBox()).y;
    await spec.fill(marker);
    assert((await dialog.innerText()).includes("nur in diesem Tab"), "Dialoginfo");
    assert(initial === (await spec.boundingBox()).y, "ruhige Dialogeingabe");
    await page.screenshot({ path: "tab-form.png" });
    await button("Abbrechen").click();
    await button("Eingaben verwerfen").click();
    assert((await edit.inputValue()) === marker, "Listeneingabe bleibt");
    const reload = async (accept) => {
      let shown = false;
      page.once("dialog", async (d) => {
        shown = d.type() === "beforeunload";
        if (accept) await d.accept();
        else await d.dismiss();
      });
      try {
        await page.reload({ timeout: 12000 });
      } catch (e) {
        if (accept || !shown) throw e;
      }
      assert(shown, "beforeunload");
    };
    await reload(false);
    assert((await edit.inputValue()) === marker, "Neuladen abbrechen");
    await reload(true);
    await page.getByText("R03Vtl14", { exact: true }).click();
    assert(
      (await edit.inputValue()) === "Vorlauf" && writes.length === 0,
      "nach Neuladen nur gespeicherter Wert",
    );
    await edit.fill(marker);
    await button("Verwerfen").click();
    await button("Alle Änderungen verwerfen").click();
    assert(
      (await edit.inputValue()) === "Vorlauf" && (await save.isDisabled()),
      "bewusst verworfen",
    );
    await edit.fill("Freigegebene Eingabe");
    outage = true;
    await save.click();
    await page.locator(".app-row-issue").first().waitFor();
    assert(
      writes.length === 0 && (await edit.inputValue()) === "Freigegebene Eingabe",
      "bei 503 bleibt der Entwurf",
    );
    outage = false;
    const checks = sessionRequestCount();
    await save.click();
    await status.filter({ hasText: "Keine offenen Änderungen" }).waitFor();
    assert(
      writes.length === 1 &&
        sessionRequestCount() === checks + 1 &&
        objects[0].textFix === "Freigegebene Eingabe",
      "nur bewusstes Speichern",
    );

    await page.reload();
    await page.getByText("R03Vtl14", { exact: true }).click();
    assert((await edit.inputValue()) === "Freigegebene Eingabe", "gespeicherter Wert nach Reload");
    await edit.fill(marker);
    const signOut = async () => {
      await button("Konto Testkonto a").click();
      await button("Abmelden").click();
    };
    await signOut();
    await button("Weiter bearbeiten").click();
    assert((await edit.inputValue()) === marker && logout === 0, "Abmeldung abgebrochen");
    await signOut();
    await button("Alle Änderungen verwerfen").click();
    await page.waitForURL("**/anmelden");
    await page.waitForTimeout(200);
    assert(logout === 1, "Abmeldung bestätigt");
    const ended = async () => {
      await page.waitForURL("**/anmelden?ended=true");
      await page.getByRole("alert").filter({ hasText: "Die Sitzung" }).waitFor();
      assert((await page.locator("[data-toast]").count()) === 0, "keine alte Meldung");
      assert(
        (await edit.count()) === 0 && !(await page.locator("body").innerText()).includes(marker),
        "alter Entwurf entfernt",
      );
      assert(
        JSON.stringify(await storage()) === JSON.stringify(baseline),
        "kein persistenter Entwurf",
      );
    };
    const expectEndOnSave = async (count, reason) => {
      await save.click();
      await ended();
      assert(writes.length === count, reason);
    };
    session = signedIn("b");
    await start();
    assert(
      (await edit.inputValue()) === "Freigegebene Eingabe" && (await save.isDisabled()),
      "neues Konto",
    );
    await edit.fill(marker);
    outage = true;
    await save.click();
    await page.locator(".il-toasts [data-toast]").first().waitFor();
    outage = false;
    session = signedIn("a");
    await expectEndOnSave(1, "kein PUT über Kontogrenze");
    await page.screenshot({ path: "tab-ended.png" });
    await start();
    await edit.fill(marker);
    session = null;
    await expectEndOnSave(1, "abgelaufene Sitzung");
    session = signedIn("c");
    await start();
    await edit.fill(marker);
    unauthorized = true;
    await expectEndOnSave(2, "401 nach erfolgreicher Sitzungsprüfung");
    unauthorized = false;
    session = signedIn("d");
    await start();
    await edit.fill(marker);
    session = signedIn("e");
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
    );
    await ended();
    assert(writes.length === 2, "sichtbar gewordener Tab nach Kontowechsel");
    await start();
    await button("Spezifikation R03Vtl14").click();
    await spec.fill(marker);
    session.session.id = "new-session";
    await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
    await ended();
    assert(writes.length === 2, "Dialog in anderer Sitzung desselben Kontos");

    await page.goto(url + "?q=Vtl");
    await button("Alle 4 bearbeiten …").click();
    session = signedIn("f");
    await button("Für 4 Objekte setzen").click();
    await ended();
    assert(!calls.includes("/controllers/c/objects/bulk"), "keine Massenänderung bei Kontowechsel");
    await start();
    await edit.fill("Gerät eins");
    await page.getByText("R03Vtl15", { exact: true }).click();
    await page
      .locator("input[aria-label^='Text fix'][aria-label$='Vtl15_AV01']")
      .fill("Gerät zwei");
    switchAfterWrite = true;
    await expectEndOnSave(3, "Kontowechsel zwischen zwei Geräten");
    assert(!errors.length, "Browserfehler oder unbekannte API");
    return {
      browser: await page.evaluate(() => navigator.userAgent),
      logout,
      writes: writes.length,
      errors,
      storage: baseline,
    };
  } finally {
    await context.close();
  }
}
