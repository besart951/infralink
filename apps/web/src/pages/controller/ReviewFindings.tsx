import { isBlockingSeverity, SEVERITIES } from "@infralink/domain";
import type { ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import type { DeviceSummaryDto } from "../../api/device-queries.ts";
import type { FindingDto, ReviewStateDto } from "../../api/review-queries.ts";
import { Button, EmptyState, Field } from "../../design-system/index.ts";
import { FindingList } from "./ReviewBar.tsx";
import { severityLabel } from "./review-labels.ts";

export type ReviewTarget = {
  readonly deviceId: string;
  readonly objectName: string | undefined;
  readonly field: string | undefined;
};

type Variant = ReviewStateDto["projectTemplates"][number];
type Device = Pick<DeviceSummaryDto, "id" | "name" | "projectTemplateId">;

export function ReviewFindings({
  findings,
  devices,
  templates,
  away,
  onOpen,
  renderTemplate,
}: {
  readonly findings: ReadonlyArray<FindingDto>;
  readonly devices: ReadonlyArray<Device>;
  readonly templates: ReadonlyArray<Variant>;
  readonly away: boolean;
  readonly onOpen: ((target: ReviewTarget) => void) | undefined;
  readonly renderTemplate: (template: Variant) => ReactNode;
}) {
  const [severity, setSeverity] = useState("");
  const [rule, setRule] = useState("");
  const [device, setDevice] = useState("");
  const [variant, setVariant] = useState<string>();
  const report = useRef<HTMLDivElement>(null);
  const origin = useRef<{
    button: HTMLButtonElement;
    main: HTMLElement | null;
    top: number;
    index: number;
  } | null>(null);
  const remember = (button: HTMLButtonElement) => {
    const main = button.closest<HTMLElement>(".app-main");
    const entries = report.current?.querySelectorAll("li") ?? [];
    const index = Array.from(entries).findIndex((entry) => entry.contains(button));
    origin.current = { button, main, index, top: main?.scrollTop ?? 0 };
  };
  useLayoutEffect(() => {
    const saved = origin.current;
    if (!saved || away || variant !== undefined) {
      return;
    }
    origin.current = null;
    if (saved.main) {
      saved.main.scrollTop = saved.top;
    }
    if (saved.button.isConnected) {
      saved.button.focus({ preventScroll: true });
    } else {
      const entries = report.current?.querySelectorAll("li");
      const next = entries?.[Math.min(saved.index, entries.length - 1)];
      const fallback = next?.querySelector("button") ?? report.current;
      fallback?.focus({ preventScroll: true });
    }
  }, [away, variant]);
  const current = templates.find((entry) => entry.id === variant);
  const byName = new Map<string, Device | undefined>();
  for (const entry of devices) {
    byName.set(entry.name, byName.has(entry.name) ? undefined : entry);
  }
  const byId = new Map(templates.map((entry) => [entry.id, entry]));
  const rules = new Set<string>(findings.map((entry) => entry.rule));
  const names = new Set(
    findings.flatMap((entry) => (entry.target.fieldDevice ? [entry.target.fieldDevice] : [])),
  );
  // Ein korrigierter Befund darf den gewählten Filter nicht still aufheben.
  if (rule) {
    rules.add(rule);
  }
  if (device) {
    names.add(device);
  }
  const visible = findings.filter(
    (entry) =>
      (!severity ||
        (severity === "blocking"
          ? isBlockingSeverity(entry.severity)
          : entry.severity === severity)) &&
      (!rule || entry.rule === rule) &&
      (!device || entry.target.fieldDevice === device),
  );
  const filtered = Boolean(severity || rule || device);
  return (
    <>
      {variant !== undefined ? (
        <div>
          <Button size="sm" ref={focusBack} onClick={() => setVariant(undefined)}>
            Zurück zum Prüfbericht
          </Button>
          {current ? renderTemplate(current) : <p role="status">Variante nicht mehr vorhanden.</p>}
        </div>
      ) : null}
      <div
        hidden={variant !== undefined}
        tabIndex={-1}
        ref={report}
        role="region"
        aria-label="Befunde"
      >
        <div className="app-review-form">
          <Field
            label="Schweregrad"
            value={severity}
            onChange={(event) => setSeverity(event.target.value)}
            options={[
              { value: "", label: "Alle" },
              { value: "blocking", label: "Alle blockierenden Fehler" },
              ...SEVERITIES.map((value) => ({ value, label: severityLabel(value) })),
            ]}
          />
          <Field
            label="Regel"
            value={rule}
            onChange={(event) => setRule(event.target.value)}
            options={[
              { value: "", label: "Alle Regeln" },
              ...[...rules].sort().map((value) => ({ value, label: value })),
            ]}
          />
          <Field
            label="Feldgerät"
            value={device}
            onChange={(event) => setDevice(event.target.value)}
            options={[
              { value: "", label: "Alle Feldgeräte" },
              ...[...names].sort().map((value) => ({ value, label: value })),
            ]}
          />
          <Button
            variant="ghost"
            size="sm"
            disabled={!filtered}
            onClick={() => {
              setSeverity("");
              setRule("");
              setDevice("");
            }}
          >
            Befundfilter zurücksetzen
          </Button>
        </div>
        <p className="il-td-meta" role="status">
          {visible.length} von {findings.length} Befunden ·{" "}
          {visible.filter((entry) => isBlockingSeverity(entry.severity)).length} blockierend
        </p>
        {visible.length === 0 ? (
          <EmptyState
            title={findings.length === 0 ? "Keine Befunde" : "Keine passenden Befunde"}
            text={
              findings.length === 0
                ? "Alle Prüfregeln sind erfüllt."
                : "Ändern Sie die Befundfilter."
            }
          />
        ) : (
          <FindingList
            findings={visible}
            actions={(finding) => {
              const { objectName, field, fieldDevice } = finding.target;
              const match = fieldDevice === undefined ? undefined : byName.get(fieldDevice);
              if (!match) {
                return null;
              }
              const template =
                match.projectTemplateId === null ? undefined : byId.get(match.projectTemplateId);
              return (
                <>
                  {onOpen ? (
                    <Button
                      size="sm"
                      aria-label={`${objectName ? "Objekt" : "Feldgerät"} öffnen · ${objectName ?? match.name} · ${finding.rule}`}
                      onClick={(event) => {
                        remember(event.currentTarget);
                        onOpen({ deviceId: match.id, objectName, field });
                      }}
                    >
                      {objectName ? "Objekt öffnen" : "Feldgerät öffnen"}
                    </Button>
                  ) : null}
                  {template ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Variante öffnen · ${template.label} · ${match.name}`}
                      onClick={(event) => {
                        remember(event.currentTarget);
                        setVariant(template.id);
                      }}
                    >
                      Variante öffnen
                    </Button>
                  ) : null}
                </>
              );
            }}
          />
        )}
      </div>
    </>
  );
}
function focusBack(button: HTMLButtonElement | null) {
  button?.focus();
}
