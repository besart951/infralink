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
  const prefix = "TEST_228_2111_BAA_Lueftungszentrale_Nord_Geschoss_03_Verteilung_Zuluft_";
  const devices = [15, 16].map((position) => ({
    ...device,
    id: "test" + position,
    name: prefix + "R03Vtl" + position,
    position,
    templateLabel: "Ventil mit stetiger Regelung und Stellungsrückmeldung",
    roomNumber: "Raum 3.12",
    bmk: "TEST-LUEFTUNG-NORD-VERTEILUNG-GESCHOSS-03-" + position,
  }));
  devices.push(
    {
      ...device,
      id: "tiny",
      position: 17,
      name: "Ventil 17",
      templateLabel: "Regler",
      textIndividual: "West",
    },
    device,
  );
  const counts = { fieldDevices: 4, objects: 16 };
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
    "/controllers/c/field-devices": { devices, canEdit },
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
  const touchTarget = devices[1];
  responses["/field-devices/" + touchTarget.id] = {
    ...responses["/field-devices/d"],
    device: touchTarget,
    objects: objects.map((o) => ({
      ...o,
      id: "touch-" + o.id,
      fieldDeviceId: touchTarget.id,
      objectName: o.objectName.replace(device.name, touchTarget.name),
    })),
  };
  const check = true;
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
  const heads = page.locator(".il-fd-head");
  const toggles = heads.locator(".il-fd-toggle");
  const first = toggles.first();
  const short = toggles.last();
  const assert = (ok, reason) => {
    if (!ok) throw Error(reason);
  };
  const frame = () =>
    page.evaluate(
      () =>
        new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))),
    );
  await short.waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const measure = async () => {
    await frame();
    return heads.evaluateAll((list) =>
      list.map((head) => {
        const rect = head.getBoundingClientRect();
        const viewport = head.closest("main").getBoundingClientRect();
        const button = head.querySelector(".il-fd-toggle");
        const right = head.querySelector(".il-fd-right");
        const pos = (el) => {
          const r = el.getBoundingClientRect();
          return [r.left - rect.left, r.top - rect.top, r.width, r.height];
        };
        const texts = Array.from(
          head.querySelectorAll(".il-fd-toggle .il-tag,.il-fd-name,.il-fd-sub"),
        );
        const visible = (el) => {
          const r = el.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(el);
          return (
            el.clientWidth > 0 &&
            el.scrollWidth <= el.clientWidth + 1 &&
            el.scrollHeight <= el.clientHeight + 1 &&
            r.left >= rect.left - 1 &&
            r.right <= rect.right + 1 &&
            r.top >= rect.top - 1 &&
            r.bottom <= rect.bottom + 1 &&
            Array.from(range.getClientRects()).every(
              (line) =>
                line.left >= r.left - 1 &&
                line.right <= r.right + 1 &&
                line.top >= r.top - 1 &&
                line.bottom <= r.bottom + 1,
            )
          );
        };
        const actions = Array.from(right.querySelectorAll("button,.il-tag"));
        const overlaps = (a, b) =>
          a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        return {
          clipped: texts.map((el) => !visible(el)),
          widths: texts.map((el) => [el.clientWidth, el.scrollWidth]),
          overflow:
            head.scrollWidth > head.clientWidth + 1 ||
            rect.left < viewport.left - 1 ||
            rect.right > viewport.right + 1,
          actions: actions.map(pos),
          covered: texts.some((t) =>
            actions.some((a) => overlaps(t.getBoundingClientRect(), a.getBoundingClientRect())),
          ),
          height: rect.height,
          open: button.getAttribute("aria-expanded"),
          description:
            document.getElementById(button.getAttribute("aria-describedby")) ===
            head.querySelector(".il-fd-sub"),
        };
      }),
    );
  };
  const readableAndClosed = (row) =>
    row.clipped.length === 3 &&
    !row.clipped.some(Boolean) &&
    !row.overflow &&
    !row.covered &&
    row.description &&
    row.open === "false";
  const log = [];
  for (const [width, height] of [
    [1366, 768],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    for (const panel of ["app-explorer", "app-catalog"]) await page.locator("#" + panel).waitFor();
    for (const scale of [1, 2]) {
      const label = width + "-" + scale;
      await page.evaluate((scale) => {
        for (const el of document.querySelectorAll(".il-fd-name,.il-fd-sub,.il-fd-head .il-tag")) {
          el.style.removeProperty("font-size");
          if (scale !== 1)
            el.style.fontSize = parseFloat(getComputedStyle(el).fontSize) * scale + "px";
        }
      }, scale);
      await first.blur();
      await page.mouse.move(1, 1);
      await first.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const base = await measure();
      await heads.first().locator(".il-fd-name").hover();
      const hovered = await measure();
      await first.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      const focused = await measure();
      assert(await first.evaluate((el) => document.activeElement === el), label + " focus");
      const stable =
        JSON.stringify(base) === JSON.stringify(hovered) &&
        JSON.stringify(base) === JSON.stringify(focused);
      const readable = base.every(readableAndClosed);
      const result = {
        label,
        readable,
        stable,
        clipped: base.map((row) => row.clipped.filter(Boolean).length),
        widths: base[0].widths,
        heights: base.map((r) => r.height),
      };
      log.push(result);
      await page.screenshot({ path: "names-" + label + ".png" });
      if (check) {
        assert(stable && readable, JSON.stringify({ label, base }));
        if (scale === 1)
          assert(base[2].height === base[3].height && base[2].height <= 43, "short labels");
      }
    }
  }
  if (check) {
    assert((await heads.count()) === 4, "device count");
    for (const item of devices) {
      const code = "R03Vtl" + item.position;
      const name = code + " " + item.name;
      const button = page.getByRole("button", { name, exact: true });
      assert(
        (await button.count()) === 1 &&
          (await page.getByText(item.name, { exact: true }).count()) === 1,
        name,
      );
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.evaluate(() =>
      document
        .querySelectorAll(".il-fd-name,.il-fd-sub,.il-fd-head .il-tag")
        .forEach((el) => el.style.removeProperty("font-size")),
    );
    await short.focus();
    await page.keyboard.press("Enter");
    const editor = page.locator("input[aria-label^='Meldeklasse']").first();
    await editor.fill("124");
    await heads.first().locator(".il-fd-name").hover();
    await frame();
    assert(
      await editor.evaluate(
        (el) => el === document.activeElement && el.value === "124" && el.dataset.dirty === "true",
      ),
      "draft focus",
    );
    assert((await first.getAttribute("aria-expanded")) === "false", "hover opened device");

    await editor.fill("123");
    await short.click();
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getTiming().iterations === 1)
          .map((animation) => animation.finished.catch(() => {})),
      ),
    );
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await page.setViewportSize({ width: 390, height: 844 });
    await heads.first().evaluate((el) => el.scrollIntoView({ block: "start" }));
    const mobile = await measure();
    assert(mobile.every(readableAndClosed), JSON.stringify(mobile));
    await page.screenshot({ path: "names-touch.png" });
    await page.setViewportSize({ width: 320, height: 740 });
    const compact = await measure();
    assert(compact.every(readableAndClosed), "320px " + JSON.stringify(compact));
    const longName = toggles.nth(1).locator(".il-fd-name");
    await longName.scrollIntoViewIfNeeded();
    const rect = await longName.boundingBox();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await editor.waitFor();
    assert((await editor.getAttribute("aria-label")).includes(touchTarget.name), "touch detail");
    assert((await toggles.nth(1).getAttribute("aria-expanded")) === "true", "touch long name");
    assert((await first.getAttribute("aria-expanded")) === "false", "wrong touch target");
    await cdp.detach();
  }
  assert(!missing.length, missing.join(","));
  return log;
}
