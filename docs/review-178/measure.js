async (page) => {
  page.setDefaultTimeout(5000);
  const check = true;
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
  await page.routeWebSocket("**/realtime**", () => {});
  await page.route("http://localhost:3000/**", (route) => {
    const path = new URL(route.request().url()).pathname;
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
  const measure = async () => {
    await frame();
    return rows.evaluateAll((list) =>
      list.map((row) => {
        const container = row.closest(".app-object-scroll, .il-fd-body");
        const table = row.closest("table").getBoundingClientRect();
        const rect = row.getBoundingClientRect();
        const round = (x) => Math.round(x * 10) / 10;
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return [
            round(r.left - table.left),
            round(r.top - rect.top),
            round(r.width),
            round(r.height),
          ];
        };
        const errors = Array.from(row.querySelectorAll(".app-nc-error"));
        return {
          w: round(table.width),
          h: round(rect.height),
          fields: Array.from(row.querySelectorAll("input.il-inline-input"), box),
          hints: Array.from(row.querySelectorAll(".app-template-value"), box),
          columns: Array.from(row.cells, (c) => box(c)[2]),
          errors: errors.map(box),
          clipped: errors.some(
            (el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
          ),
          scroll: container.scrollLeft,
        };
      }),
    );
  };
  await first.waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const assert = (ok, reason) => {
    if (!ok) throw new Error(reason);
  };
  const stable = (before, after) =>
    JSON.stringify([before.w, before.h, before.fields, before.hints, before.columns]) ===
    JSON.stringify([after.w, after.h, after.fields, after.hints, after.columns]);
  const shown = async (locator) =>
    locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const x = el.closest(".app-object-scroll, .il-fd-body").getBoundingClientRect();
      const y = el.closest("main").getBoundingClientRect();
      return (
        r.left >= x.left - 1 &&
        r.right <= x.right + 1 &&
        r.top >= y.top - 1 &&
        r.bottom <= y.bottom + 1
      );
    });
  const cdp = await page.context().newCDPSession(page);
  const report = [];
  for (const [width, height, scale] of [
    [1366, 768, 1],
    [1920, 1080, 1],
    [1366, 768, 2],
    [1920, 1080, 2],
  ]) {
    const label = width + "-" + scale;
    await page.setViewportSize({ width: width / scale, height: height / scale });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: width / scale,
      height: height / scale,
      deviceScaleFactor: scale,
      mobile: false,
    });
    await frame();
    for (const panel of ["app-explorer", "app-catalog"]) {
      const side = page.locator("#" + panel);
      if (scale === 2) {
        await side.waitFor({ state: "hidden" });
        await page.locator('button[aria-controls="' + panel + '"]').click();
        await side.waitFor();
        await page.keyboard.press("Escape");
        await side.waitFor({ state: "hidden" });
      } else await side.waitFor();
    }
    const hasFocus = () => first.evaluate((el) => document.activeElement === el);
    const seesError = async () =>
      (await shown(first)) && (await shown(rows.first().locator(".app-nc-error")));
    const inputs = rows.first().locator("input.il-inline-input");
    await inputs.first().focus();
    await inputs.first().evaluate((el) => el.scrollIntoView({ inline: "start", block: "center" }));
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert(await hasFocus(), label + " tab");
    const clean = await measure();
    await first.fill("124");
    const dirty = await measure();
    await first.fill("999");
    const failed = await measure();
    const focus = await hasFocus();
    const visible = await seesError();

    const saveFromLeft = async () => {
      await first.evaluate((el) => {
        el.closest(".app-object-scroll, .il-fd-body").scrollLeft = 0;
      });
      await page.keyboard.press("Control+s");
      await frame();
      return (await hasFocus()) && (await seesError());
    };
    const stillFocused = await saveFromLeft();
    await next.fill("888");
    const two = await measure();
    const refocused = await saveFromLeft();
    await first.fill("124");
    await next.fill("123");
    const corrected = await measure();
    await first.fill("123");
    const validAgain = await measure();
    const longText = "Langer Testwert ".repeat(5);
    const original = await inputs.first().inputValue();
    await inputs.first().fill(longText);
    const extended = await measure();
    await inputs.first().fill(original);
    const all = [clean, dirty, failed, two, corrected, validAgain, extended];
    const bottom = (box) => box[1] + box[3];
    const aligned = all.every((set) =>
      set.every(
        (row, index) =>
          row.fields.length === 3 &&
          row.fields.every((field) => field[1] === row.fields[0][1]) &&
          row.hints.length === (index === 0 ? 3 : 0) &&
          row.hints.every(
            (hint, i) =>
              hint[0] === row.fields[i][0] &&
              hint[1] === row.hints[0][1] &&
              hint[1] >= bottom(row.fields[i]) - 0.1,
          ) &&
          row.errors.every(
            (error) =>
              error[0] === row.fields[2][0] &&
              error[1] >= bottom(row.hints[2] ?? row.fields[2]) - 0.1,
          ),
      ),
    );
    const fixed = all.every((set) => set.every((row, i) => stable(clean[i], row)));
    const alerts = all.map((set) => set.flatMap((row) => row.errors).length);
    const summary = {
      label,
      normal: clean[0],
      error: failed[0],
      aligned,
      fixed,
      visible,
      focus,
      stillFocused,
      refocused,
      alerts,
    };
    report.push(summary);
    assert((await page.evaluate(() => innerWidth)) === width / scale, "viewport");
    await first.fill("999");
    await first.evaluate((el) => el.scrollIntoView({ inline: "center", block: "center" }));
    await frame();
    await page.screenshot({ path: "nc-" + label + ".png" });
    await first.fill("123");
    if (check) {
      assert(
        aligned && fixed && visible && focus && stillFocused && refocused,
        JSON.stringify(summary),
      );
      assert(
        failed[0].scroll === dirty[0].scroll && !two.some((row) => row.clipped),
        label + " scroll or clipping",
      );
      assert(alerts.join(",") === "0,0,1,2,0,0,0", label + " alerts");
    }
  }
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  await cdp.detach();
  assert(missing.length === 0, missing.join(","));
  return report;
}
