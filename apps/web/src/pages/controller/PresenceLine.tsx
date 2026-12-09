import type { PresenceEntry } from "@infralink/domain";
import type { DeviceSummaryDto } from "../../api/device-queries.ts";
import { Tag } from "../../design-system/index.ts";

/** Wer sonst am Controller arbeitet und an welchem Feldgerät (Pflichtenheft 7.4), live aktualisiert. */
export function PresenceLine({
  entries,
  userId,
  devices,
}: {
  readonly entries: ReadonlyArray<PresenceEntry>;
  readonly userId: string | undefined;
  readonly devices: ReadonlyArray<DeviceSummaryDto>;
}) {
  const others = entries.filter((entry) => entry.userId !== userId);
  if (others.length === 0) {
    return null;
  }
  const names = new Map(
    devices.map((device) => [device.id, device.name.split("_").at(-1) ?? device.name]),
  );
  return (
    <p className="app-presence" aria-live="polite">
      <span className="il-meta-label">Hier arbeiten auch:</span>
      {others.map((entry) => (
        <Tag key={`${entry.userId}-${entry.fieldDeviceId ?? ""}`}>
          {entry.fieldDeviceId === null
            ? entry.name
            : `${entry.name} · ${names.get(entry.fieldDeviceId) ?? "Feldgerät"}`}
        </Tag>
      ))}
    </p>
  );
}
