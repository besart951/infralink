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
  const counts = { fieldDevices: 1, objects: 4 };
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
  const missing = [];
  const writes = [];
  const rejection = (objectName, field, message, hint) => ({
    rule: "PR-14",
    severity: "blocks-save",
    target: { fieldDevice: device.name, objectName, field },
    message,
    hint,
  });
  const findings = [
    rejection(
      objects[0].objectName,
      "notificationClass",
      "Meldeklasse 124 fehlt in B3.",
      "Eine Meldeklasse aus B3 wählen.",
    ),
    rejection(
      objects[1].objectName,
      "stateText",
      "Zustandstext «Unbekannt» fehlt in B2.",
      "Einen Zustandstext aus B2 wählen.",
    ),
  ];
  await page.routeWebSocket("**/realtime**", () => {});
  await page.route("http://localhost:3000/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "PUT" && path === "/field-devices/d") {
      writes.push(route.request().postDataJSON());
      return route.fulfill({
        status: 422,
        json: { code: "RULES", message: findings[0].message, findings },
      });
    }
    const json = responses[path];
    if (!json) missing.push(path);
    return json ? route.fulfill({ json }) : route.abort();
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("http://localhost:5195/m/t/anlagen/228/1111/BAA");
  await page.getByText("R03Vtl14", { exact: true }).click();
  const rows = page
    .locator(".app-device-body .il-table tbody tr")
    .filter({ has: page.locator("input[aria-label^='Meldeklasse']") });
  const first = rows.first().locator("input[aria-label^='Meldeklasse']");
  const next = rows.nth(1).locator("input[aria-label^='Meldeklasse']");
  const frame = () =>
    page.evaluate(
      () =>
        new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))),
    );
  await first.waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await first.evaluate((el) => el.scrollIntoView({ inline: "center", block: "center" }));
  const state = rows.nth(1).locator("input[aria-label^='Zustandstext']");
  const assert = (ok, name) => {
    if (!ok) throw new Error(name);
  };
  const inspect = async (locator = first) => {
    await frame();
    return locator.evaluate((el) => {
      const css = getComputedStyle(el);
      const surface = (node) => {
        for (let p = node; p; p = p.parentElement) {
          const bg = getComputedStyle(p).backgroundColor;
          if (bg !== "rgba(0, 0, 0, 0)") return bg;
        }
        throw Error("missing background");
      };
      const outer = surface(el.parentElement),
        inner = surface(el);
      const lum = (color) =>
        color
          .match(/[\d.]+/g)
          .map(Number)
          .map((v) => v / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a, b) => {
        const x = lum(a) + 0.05,
          y = lum(b) + 0.05;
        return Math.floor(100 * Math.max(x / y, y / x)) / 100;
      };
      const error = el.parentElement.querySelector(".app-cell-error");
      const stripe = css.boxShadow.match(/rgb\([^)]+\)/)?.[0];
      const linked =
        error &&
        el
          .getAttribute("aria-describedby")
          .split(" ")
          .filter((id) => document.getElementById(id) === error).length === 1 &&
        !error.closest('[role="alert"],[aria-live]') &&
        !el.hasAttribute("aria-description");
      return {
        border: css.borderTopColor,
        style: css.borderTopStyle,
        outline: css.outlineStyle,
        dirty: el.dataset.dirty === "true",
        invalid: el.getAttribute("aria-invalid") === "true",
        focused: el === document.activeElement,
        readOnly: el.readOnly,
        inner,
        outer,
        linked,
        marker: stripe,
        borderRatio: css.borderTopColor.startsWith("rgb(")
          ? Math.min(ratio(css.borderTopColor, outer), ratio(css.borderTopColor, inner))
          : null,
        focusRatio: css.outlineStyle !== "none" ? ratio(css.outlineColor, outer) : null,
        dirtyRatio: stripe ? ratio(stripe, inner) : null,
        textRatio: error ? ratio(getComputedStyle(error).color, surface(error)) : null,
      };
    });
  };
  const reports = [];
  const save = page.getByRole("button", { name: /^Alle speichern/ });
  const errorCount = () => page.locator(".app-cell-error").count();
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await page.mouse.move(1, 1);
    await first.evaluate((el) => {
      el.blur();
      el.scrollIntoView({ block: "center", inline: "center" });
    });
    const normal = await inspect();
    assert(
      !normal.invalid && !normal.dirty && !normal.focused && normal.borderRatio === null,
      "normal",
    );
    await first.hover();
    const hover = await inspect();
    await first.evaluate((el) => (el.readOnly = true));
    const readOnly = await inspect();
    assert(readOnly.readOnly && readOnly.style === "dotted", "read only");
    await first.evaluate((el) => (el.readOnly = false));
    await page.mouse.move(1, 1);
    await rows.first().locator("input[aria-label^='Zustandstext']").focus();
    await page.keyboard.press("Tab");
    const focus = await inspect();
    assert(focus.focused && focus.outline === "solid" && focus.focusRatio >= 3, "focus");
    await first.fill("124");
    const dirty = await inspect();
    assert(dirty.dirty && !dirty.invalid && dirty.marker && dirty.outline === "solid", "dirty");
    await first.fill("999");
    await first.hover();
    const local = await inspect();
    assert(
      local.focused &&
        local.invalid &&
        local.linked &&
        local.dirty &&
        local.marker === dirty.marker &&
        local.style === "dashed" &&
        local.border !== dirty.border &&
        local.focusRatio >= 3,
      "local",
    );
    await next.fill("888");
    const sent = writes.length;
    await save.click();
    const blocked = await inspect();
    assert(
      blocked.focused &&
        blocked.invalid &&
        blocked.linked &&
        (await errorCount()) === 2 &&
        writes.length === sent,
      "local save",
    );
    await first.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" }));
    await page.screenshot({ path: "local-" + colorScheme + ".png" });
    await page.keyboard.press("Control+s");
    const toast = page.locator(".il-toast-text");
    await toast.filter({ hasText: "0–255" }).waitFor();
    assert((await toast.count()) === 1 && writes.length === sent, "single feedback when focused");
    await page.getByRole("button", { name: "Meldung schliessen" }).click();
    await first.focus();
    await page.keyboard.press("Control+s");
    await toast.filter({ hasText: "0–255" }).waitFor();
    await page.keyboard.press("Control+s");
    assert((await toast.count()) === 1 && writes.length === sent, "no duplicate feedback");
    await first.fill("124");
    await toast.waitFor({ state: "hidden" });
    const corrected = await inspect();
    assert(
      corrected.dirty &&
        !corrected.invalid &&
        corrected.border === dirty.border &&
        (await errorCount()) === 1,
      "correction",
    );
    await next.fill("123");
    assert(!(await inspect(next)).dirty && (await errorCount()) === 0, "revert");
    await state.fill("Unbekannt");
    await page.keyboard.press("Control+s");
    await page.locator(".app-cell-error").filter({ hasText: "B3" }).waitFor();
    assert(
      writes.length === sent + 1 &&
        writes[sent].objectValues.AV01.notificationClass === 124 &&
        writes[sent].objectValues.AV02.stateText === "Unbekannt" &&
        (await errorCount()) === 2,
      "server save",
    );
    await toast.filter({ hasText: "B3" }).waitFor();
    assert((await toast.count()) === 1, "server toast");
    const server = await inspect();
    const b2 = await inspect(state);
    for (const field of [server, b2])
      assert(
        field.invalid &&
          field.dirty &&
          field.linked &&
          field.border === local.border &&
          field.style === "dashed",
        "server field",
      );
    await page.getByRole("button", { name: "Prüfen · AV01", exact: true }).click();
    assert((await inspect()).focused, "server target");
    await first.evaluate((el) => el.scrollIntoView({ block: "center", inline: "center" }));
    await page.screenshot({ path: "server-" + colorScheme + ".png" });
    await first.fill("0124");
    assert((await inspect()).invalid && (await errorCount()) === 2, "same numeric value");
    await first.fill("98");
    assert(
      !(await inspect()).invalid && (await inspect(state)).invalid && (await errorCount()) === 1,
      "independent B2",
    );
    await state.fill("Aus; Ein");
    await first.fill("123");
    await frame();
    assert(
      (await errorCount()) === 0 && !(await page.locator(".app-row-issue").count()),
      "cleanup",
    );
    assert((await toast.count()) === 0, "obsolete server feedback dismissed");
    const states = { hover, readOnly, focus, dirty, local, blocked, corrected, server, b2 };
    for (const [name, field] of Object.entries(states)) {
      assert(
        field.borderRatio >= 3 &&
          [field.focusRatio, field.dirtyRatio].every((v) => v === null || v >= 3) &&
          (field.textRatio === null || field.textRatio >= 4.5),
        name + JSON.stringify(field),
      );
    }
    reports.push({ colorScheme, states });
  }
  // Eine Antwort erst dann liefern, wenn die NC bereits korrigiert ist.
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("http://localhost:3000/field-devices/d", async (route) => {
    if (route.request().method() === "PUT") await gate;
    await route.fallback();
  });
  await first.fill("124");
  await state.fill("Unbekannt");
  const requested = page.waitForRequest((request) => request.method() === "PUT");
  await page.keyboard.press("Control+s");
  await requested;
  await first.fill("98");
  release();
  await page.locator(".app-cell-error").filter({ hasText: "B2" }).waitFor();
  assert(
    !(await inspect()).invalid && (await inspect(state)).invalid && (await errorCount()) === 1,
    "late response",
  );
  await page.locator(".il-toast-text").filter({ hasText: "B2" }).waitFor();
  await page.emulateMedia({ forcedColors: "active" });
  await first.fill("999");
  await frame();
  const forced = await first.evaluate((el) => {
    const css = getComputedStyle(el);
    return [css.borderInlineStartStyle, css.borderTopStyle, css.outlineStyle];
  });
  assert(forced.join(",") === "double,dashed,solid", "forced colors " + forced);
  // FA-708: Auch eine Rückkehr zum alten Wert ist nach erfolgreichem PUT eine neue Änderung.
  await page.emulateMedia({ forcedColors: "none" });
  assert((await page.locator(".il-toast-text").count()) === 0, "late feedback dismissed on edit");
  await state.fill("Aus; Ein");
  await first.fill("123");
  let accept;
  const accepted = [];
  const hold = new Promise((resolve) => {
    accept = resolve;
  });
  await page.route("http://localhost:3000/field-devices/d", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    const data = route.request().postDataJSON();
    accepted.push([data.version, data.objectValues.AV01.notificationClass]);
    await hold;
    objects[0].notificationClass = data.objectValues.AV01.notificationClass;
    device.version++;
    await route.fulfill({ json: { version: device.version } });
  });
  await first.fill("124");
  const node = await first.elementHandle();
  await node.evaluate((el) => el.addEventListener("blur", () => (el.dataset.blurred = "true")));
  const sent = page.waitForRequest((r) => r.method() === "PUT");
  await page.keyboard.press("Control+s");
  await sent;
  try {
    await page.locator(".app-device-list[aria-busy=true]").waitFor();
    assert(await save.isDisabled(), "no duplicate write");
    await first.fill("123");
  } finally {
    accept();
  }
  await page.locator(".app-device-list[aria-busy=false]").waitFor();
  assert(
    (await first.inputValue()) === "123" &&
      (await inspect()).dirty &&
      (await save.isEnabled()) &&
      (await node.evaluate((el) => el === document.activeElement && !el.dataset.blurred)),
    "retyped value and focus after PUT",
  );
  const second = page.waitForResponse((r) => r.request().method() === "PUT");
  await page.keyboard.press("Control+s");
  await second;
  await page.locator(".app-device-list[aria-busy=false]").waitFor();
  assert(
    JSON.stringify(accepted) === "[[1,124],[2,123]]" &&
      !(await inspect()).dirty &&
      (await save.isDisabled()) &&
      (await first.inputValue()) === "123",
    "only the second save commits the retyped value",
  );
  assert(!missing.length, missing.join(","));
  return reports.map(({ colorScheme, states }) => ({
    colorScheme,
    measurements: Object.fromEntries(
      Object.entries(states).map(([name, v]) => [
        name,
        [v.borderRatio, v.focusRatio, v.dirtyRatio, v.textRatio],
      ]),
    ),
  }));
}
