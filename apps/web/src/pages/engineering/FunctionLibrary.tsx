import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { validFunctionBlock, functionLabelError, hasNewerBlock } from "@infralink/domain";
import type { FunctionBlock, FunctionDefinition } from "@infralink/domain";
import type { ControllerScope } from "../../api/hardware-queries.ts";
import { functionsKey, publishBlock } from "../../api/function-queries.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, Field, Toggle, DraftStatus, Dialog } from "../../design-system/index.ts";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";

function newCheck() {
  return { id: crypto.randomUUID(), action: "", expected: "" };
}
function empty(): FunctionDefinition {
  return { name: "", source: "", text: "", parameters: [], references: [], checks: [newCheck()] };
}
type Props = {
  scope: ControllerScope;
  previous: FunctionBlock | null;
  blocks: Array<FunctionBlock>;
  disabled: boolean;
  close: (saved?: FunctionBlock) => void;
};
export function FunctionLibrary({ scope, previous, blocks, disabled, close }: Props) {
  const [definition, set] = useState<FunctionDefinition>(() => previous?.definition ?? empty());
  const [dirty, mark] = useState(false);
  const [discard, ask] = useState(false);
  const [confirmed, confirm] = useState(false);
  const client = useQueryClient(),
    session = useQuery(sessionQuery);
  const { parameters, references, checks } = definition;
  const stale = previous && hasNewerBlock(blocks, previous);
  const duplicate =
    !previous &&
    blocks.some((b) => b.definition.name.toLowerCase() === definition.name.trim().toLowerCase());
  const valid = validFunctionBlock(definition);
  const save = useMutation({
    mutationFn: async () => {
      await verifyDraftSession(client, session.data);
      return publishBlock(scope, { definition, previousId: previous?.id ?? null, confirmed: true });
    },
    onSuccess: async (b) => {
      await client.invalidateQueries({ queryKey: functionsKey(scope) });
      close(b);
    },
    onError: async () => client.invalidateQueries({ queryKey: functionsKey(scope) }),
  });
  function change(update: Partial<FunctionDefinition>) {
    mark(true);
    confirm(false);
    save.reset();
    set({ ...definition, ...update });
  }
  function quit() {
    if (save.isPending) {
      return;
    }
    if (dirty) {
      ask(true);
    } else {
      close();
    }
  }
  const warning = disabled
    ? "Freigabe gesperrt. Bitte Verbindung und Rechte prüfen."
    : stale
      ? "Eine neuere Fassung liegt vor. Bitte diese als Grundlage wählen."
      : duplicate
        ? "Name bereits vergeben. Für eine Folgefassung den bestehenden Baustein wählen."
        : !valid
          ? "Name, Fachquelle, Text und mindestens einen vollständigen Prüfschritt angeben. Parameter und Bezüge eindeutig benennen."
          : "";
  return (
    <Dialog
      wide
      open
      title={
        discard
          ? "Baustein verwerfen?"
          : previous
            ? "Neue Fassung · " + previous.definition.name
            : "Baustein freigeben"
      }
      onRequestClose={() => (discard ? ask(false) : quit())}
      footer={
        discard ? (
          <>
            <Button variant="danger" onClick={() => close()}>
              Entwurf verwerfen
            </Button>
            <Button variant="primary" onClick={() => ask(false)}>
              Weiter bearbeiten
            </Button>
          </>
        ) : (
          <>
            <Button disabled={save.isPending} onClick={quit}>
              Abbrechen
            </Button>
            <Button
              variant="primary"
              disabled={Boolean(warning) || !confirmed || save.isPending}
              onClick={() => save.mutate()}
            >
              Fassung v{(previous?.version ?? 0) + 1} freigeben
            </Button>
          </>
        )
      }
    >
      {discard ? (
        <p>Die ungespeicherte Fassung geht verloren.</p>
      ) : (
        <div className="app-eng-stack">
          <DraftStatus dirty={dirty} saving={save.isPending} />
          <fieldset disabled={save.isPending} className="app-eng-stack">
            <legend>Fachliche Grundlage</legend>
            {previous ? (
              <strong>
                {definition.name} · Grundlage v{previous.version}
              </strong>
            ) : (
              <Field
                label="Bausteinname"
                maxLength={150}
                value={definition.name}
                required
                onChange={(e) => change({ name: e.target.value })}
                error={duplicate ? "Name bereits vergeben." : undefined}
              />
            )}
            <Field
              maxLength={8000}
              label="Fachquelle mit Stand"
              value={definition.source}
              required
              onMultilineChange={(source) => change({ source })}
            />
            <Field
              maxLength={8000}
              label="Funktionstext"
              value={definition.text}
              required
              onMultilineChange={(text) => change({ text })}
            />
          </fieldset>
          <fieldset disabled={save.isPending} className="app-eng-stack">
            <legend>Parameter</legend>
            {parameters.map((p, i) => (
              <div key={p.id} className="app-eng-fields">
                <Field
                  label={"Parameter " + (i + 1)}
                  value={p.label}
                  error={functionLabelError([...parameters, ...references], p)}
                  maxLength={150}
                  required
                  onChange={(e) =>
                    change({
                      parameters: parameters.map((x) =>
                        x === p ? { ...p, label: e.target.value } : x,
                      ),
                    })
                  }
                />
                <Field
                  label={"Einheit " + (i + 1)}
                  value={p.unit}
                  maxLength={150}
                  onChange={(e) =>
                    change({
                      parameters: parameters.map((x) =>
                        x === p ? { ...p, unit: e.target.value } : x,
                      ),
                    })
                  }
                />
                <Button
                  aria-label={"Parameter entfernen " + (i + 1)}
                  onClick={() => change({ parameters: parameters.filter((x) => x !== p) })}
                >
                  Entfernen
                </Button>
              </div>
            ))}
            <div>
              <Button
                disabled={parameters.length >= 80}
                onClick={() =>
                  change({
                    parameters: [...parameters, { id: crypto.randomUUID(), label: "", unit: "" }],
                  })
                }
              >
                Parameter hinzufügen
              </Button>
            </div>
          </fieldset>
          <fieldset disabled={save.isPending} className="app-eng-stack">
            <legend>Gerätebezüge</legend>
            {references.map((p, i) => (
              <div key={p.id} className="app-eng-fields">
                <Field
                  label={"Gerätebezug " + (i + 1)}
                  required
                  maxLength={150}
                  value={p.label}
                  error={functionLabelError([...parameters, ...references], p)}
                  onChange={(e) =>
                    change({
                      references: references.map((x) =>
                        x === p ? { ...p, label: e.target.value } : x,
                      ),
                    })
                  }
                />
                <Field
                  label={"Ziel " + (i + 1)}
                  value={p.point ? "point" : "device"}
                  options={[
                    { label: "Nur Feldgerät", value: "device" },
                    { label: "Feldgerät und Datenpunkt", value: "point" },
                  ]}
                  onChange={(e) =>
                    change({
                      references: references.map((x) =>
                        x === p ? { ...p, point: e.target.value === "point" } : x,
                      ),
                    })
                  }
                />
                <Button
                  aria-label={"Gerätebezug entfernen " + (i + 1)}
                  onClick={() => change({ references: references.filter((x) => x !== p) })}
                >
                  Entfernen
                </Button>
              </div>
            ))}
            <div>
              <Button
                disabled={references.length >= 80}
                onClick={() =>
                  change({
                    references: [
                      ...references,
                      { id: crypto.randomUUID(), label: "", point: false },
                    ],
                  })
                }
              >
                Gerätebezug hinzufügen
              </Button>
            </div>
          </fieldset>
          <fieldset disabled={save.isPending} className="app-eng-stack">
            <legend>Prüfschritte</legend>
            {checks.map((p, i) => (
              <div key={p.id} className="app-eng-stack">
                <Field
                  maxLength={8000}
                  label={"Prüfschritt " + (i + 1)}
                  value={p.action}
                  required
                  onMultilineChange={(action) =>
                    change({ checks: checks.map((x) => (x === p ? { ...p, action } : x)) })
                  }
                />
                <Field
                  maxLength={8000}
                  label={"Erwartetes Ergebnis " + (i + 1)}
                  value={p.expected}
                  required
                  onMultilineChange={(expected) =>
                    change({ checks: checks.map((x) => (x === p ? { ...p, expected } : x)) })
                  }
                />
                {checks.length > 1 ? (
                  <div>
                    <Button
                      aria-label={"Prüfschritt entfernen " + (i + 1)}
                      onClick={() => change({ checks: checks.filter((x) => x !== p) })}
                    >
                      Entfernen
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
            <div>
              <Button
                disabled={checks.length >= 80}
                onClick={() => change({ checks: [...checks, newCheck()] })}
              >
                Prüfschritt hinzufügen
              </Button>
            </div>
          </fieldset>
          {warning ? <p role="status">{warning}</p> : null}
          <label className="app-eng-actions">
            <Toggle
              label="Fachquelle und Fassung geprüft"
              disabled={Boolean(warning) || save.isPending}
              checked={confirmed}
              onChange={(e) => confirm(e.currentTarget.checked)}
            />
            Fachquelle und Fassung geprüft
          </label>
          <p>
            Die Freigabe gilt für den Mandanten und bleibt unveränderlich. Bestehende Beschriebe
            behalten ihre Fassung.
          </p>
          {save.isError ? (
            <p role="alert" className="il-field-error">
              {problemOf(save.error)?.message ?? "Freigabe fehlgeschlagen. Erneut versuchen."}
            </p>
          ) : null}
        </div>
      )}
      <UnsavedChangesGuard dirty={dirty} formSaving={save.isPending} onDiscard={() => close()} />
    </Dialog>
  );
}
