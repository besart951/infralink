import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useRef, useId, useState } from "react";
import type { DeviceDetailDto, ObjectRowDto } from "../../api/device-queries.ts";
import { deviceDetailQuery } from "../../api/device-queries.ts";
import type { HwPointType } from "../../design-system/index.ts";
import { Button, Dialog, HW_POINT_TYPES } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { addressOf } from "./device-draft.ts";
import { fieldLabel } from "./review-labels.ts";

const hardware = {
  DO: "Digitalausgang",
  AO: "Analogausgang",
  DI: "Digitaleingang",
  AI: "Analogeingang",
} satisfies Record<HwPointType, string>;
const roles = { P: "P · Planer (Phase 3)", U: "U · Unternehmer (Phase 5)" } satisfies Record<
  ObjectRowDto["responsibility"],
  string
>;

function deviationOf(object: ObjectRowDto) {
  if (object.origin === "custom") {
    return "custom";
  }
  return object.overrides.length > 0 ? "overrides" : "none";
}

function explanation(object: ObjectRowDto) {
  const deviation = deviationOf(object);
  const notes = [roles[object.responsibility]];
  for (const point of HW_POINT_TYPES) {
    const count = object.hwPoints[point];
    if (count > 0) {
      notes.push(`${point} · ${hardware[point]} × ${count}`);
    }
  }
  if (object.alarmDefinition !== null) {
    notes.push("ALM · Alarmdefinition hinterlegt");
  }
  if (deviation === "custom") {
    notes.push("Abw. · Eigenes Objekt ohne Vorlage");
  } else if (deviation === "overrides") {
    notes.push("Abw. · Werte weichen von der Vorlage ab");
  }
  return notes.map((note) => <div key={note}>{note}</div>);
}

function formatComparisonValue(value: string | boolean | number | null | undefined) {
  if (value === undefined) {
    return "Nicht verfügbar";
  }
  if (value === null || value === "") {
    return "Leer";
  }
  if (typeof value === "boolean") {
    return value ? "Ja" : "Nein";
  }
  return value;
}

type Saved = {
  readonly object: ObjectRowDto;
  readonly templateValues?: DeviceDetailDto["templateValues"];
};
function Details({ object, templateValues }: Saved) {
  const deviation = deviationOf(object);
  const base = templateValues?.[addressOf(object)];
  return (
    <div className="app-flag-details">
      <strong className="il-mono">{object.objectName}</strong>
      <div>{explanation(object)}</div>
      {object.alarmDefinition !== null &&
      (deviation !== "overrides" || !object.overrides.includes("alarmDefinition")) ? (
        <div>Alarmdefinition · {formatComparisonValue(object.alarmDefinition)}</div>
      ) : null}
      {deviation === "custom" ? null : deviation === "none" ? (
        <div>Keine abweichenden Felder.</div>
      ) : (
        <table>
          <caption>Abweichungen · gespeicherter Stand</caption>
          <thead>
            <tr>
              <th scope="col">Feld</th>
              <th scope="col">Vorlage</th>
              <th scope="col">Istwert</th>
            </tr>
          </thead>
          <tbody>
            {object.overrides.map((field) => (
              <tr key={field}>
                <th scope="row">{fieldLabel(field)}</th>
                <td>{formatComparisonValue(base?.[field])}</td>
                <td>{formatComparisonValue(object[field])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

type Lookup = {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly object: ObjectRowDto;
};

// FA-506: In der Trefferliste erst beim Öffnen laden. Beide Werte aus derselben Antwort beziehen.
function LoadDetails({ tenantId, controllerId, object }: Lookup) {
  const detail = useQuery(deviceDetailQuery(tenantId, controllerId, object.fieldDeviceId));
  if (detail.isError) {
    return (
      <div role="alert">
        <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
      </div>
    );
  }
  if (detail.isPending) {
    return <span role="status">Lade Vergleich …</span>;
  }
  const current = detail.data.objects.find((row) => row.id === object.id);
  return current ? (
    <Details object={current} templateValues={detail.data.templateValues} />
  ) : (
    <span role="alert">Objekt nicht mehr verfügbar.</span>
  );
}

function prepareHint(panel: HTMLDivElement) {
  // Ältere Popover-Implementierungen interpretieren «hint» als «manual» und ignorieren Escape.
  if (panel.popover !== "hint") {
    panel.popover = "auto";
  }
  if (!CSS.supports("position-area: block-start")) {
    const rect = panel.previousElementSibling?.getBoundingClientRect();
    if (rect) {
      const below = rect.top < window.innerHeight / 2;
      panel.style.top = below ? `${rect.bottom}px` : "auto";
      panel.style.bottom = below ? "auto" : `${window.innerHeight - rect.top}px`;
      panel.style.setProperty("--trigger-center", `${rect.left + rect.width / 2}px`);
    }
  }
}

type Props = (Required<Saved> | Lookup) & { readonly children: ReactNode };
export function ObjectFlagHelp(props: Props) {
  const { object, children } = props;
  const [open, setOpen] = useState(false);
  const hint = useRef<HTMLDivElement>(null);
  const id = useId();
  return (
    <div className="app-flag-info">
      <Button
        variant="ghost"
        size="sm"
        {...{ interestfor: open ? undefined : id }}
        aria-describedby={id}
        aria-haspopup="dialog"
        onClick={() => {
          hint.current?.hidePopover?.();
          setOpen(true);
        }}
      >
        {children} Details <span className="il-visually-hidden">zu {object.objectName}</span>
      </Button>
      <div
        id={id}
        ref={hint}
        popover="hint"
        role="tooltip"
        className="app-flag-hint"
        onBeforeToggle={(event) => {
          if (event.newState === "open") {
            prepareHint(event.currentTarget);
          }
        }}
      >
        {explanation(object)}
      </div>
      {open ? (
        <Dialog
          open
          title={`Kennzeichen · ${addressOf(object)}`}
          onClose={() => setOpen(false)}
          footer={
            <form method="dialog">
              <Button type="submit" variant="primary">
                Zurück zur Liste
              </Button>
            </form>
          }
        >
          {"tenantId" in props && deviationOf(object) === "overrides" ? (
            <LoadDetails {...props} />
          ) : (
            <Details {...props} />
          )}
        </Dialog>
      ) : null}
    </div>
  );
}
