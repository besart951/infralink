import type { B5ImportReportDto } from "./imports.schemas.ts";

/** Nur für explizite lokale Testläufe. Produktive Importe bestätigen die Namen im Dialog. */
export function developmentNameChoices(preview: B5ImportReportDto) {
  return {
    default: "infralink",
    versions: {
      controllers: Object.fromEntries(
        preview.controllers.flatMap(({ gaDevice, version }) =>
          version === null ? [] : [[gaDevice, version]],
        ),
      ),
      devices: {},
    },
    fields: Object.fromEntries(
      preview.devices.flatMap((device) =>
        device.status === "new" && device.note === null
          ? device.differences
              .filter((diff) => diff.field === "objectName")
              .map((diff) => [diff.key, "infralink"])
          : [],
      ),
    ),
  };
}
