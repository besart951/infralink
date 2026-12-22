import {
  b4RequestPart,
  parseTemplatePattern,
  BACNET_OBJECT_TYPES,
  RESPONSIBILITIES,
} from "@infralink/domain";
import type { BacnetObjectType, Responsibility } from "@infralink/domain";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useRef, useState } from "react";
import { catalogVersionQuery, currentCatalogQuery } from "../../api/catalog-queries.ts";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import { problemOf } from "../../api/problem.ts";
import { structureKey } from "../../api/structure-queries.ts";
import {
  Button,
  Dialog,
  EmptyState,
  Field,
  Flag,
  IconButton,
  InlineInput,
  Tag,
} from "../../design-system/index.ts";
import { useNotify } from "../../feedback/toaster.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { TableScroll } from "../../shell/TableScroll.tsx";

function message(error: unknown): string {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

const projectTemplatesQuery = (tenantId: string, projectId: string) =>
  queryOptions({
    queryKey: [...structureKey(tenantId), "project-templates", projectId],
    queryFn: async () =>
      unwrap(
        await api.GET("/projects/{id}/templates", {
          params: { path: { id: projectId }, header: tenantHeader(tenantId) },
        }),
      ),
  });

type TemplateList = Awaited<
  ReturnType<NonNullable<ReturnType<typeof projectTemplatesQuery>["queryFn"]>>
>;
type ProjectTemplateDto = TemplateList["templates"][number];
type TemplateObject = ProjectTemplateDto["objects"][number];
type Change = ProjectTemplateDto["changes"][number];

const HW = ["DO", "AO", "DI", "AI"] as const;

type NewApparatusBody = {
  kind: "new";
  pattern: string;
  title: string;
  category: string;
  plantCode: number;
  b4SystemPart?: string;
  reason: string;
  objects: Array<TemplateObject>;
};

/** Kurzfassung der Unterschiede zur Katalogvorlage, z. B. «1 entfernt, 2 geändert» (PR-18). */
export function changeSummary(changes: ReadonlyArray<Change>): string {
  const count = (kind: Change["kind"]) => changes.filter((change) => change.kind === kind).length;
  const parts = [
    [count("removed"), "entfernt"],
    [count("added"), "hinzugefügt"],
    [count("changed"), "geändert"],
  ] as const;
  const text = parts.flatMap(([value, label]) => (value === 0 ? [] : [`${value} ${label}`]));
  return text.length === 0 ? "wie Katalog" : text.join(", ");
}

/** Unterschiede im Einzelnen, z. B. «AI01 entfernt · AO01 geändert (textFix)». */
export function changeDetails(changes: ReadonlyArray<Change>): string {
  return changes
    .map((change) => {
      switch (change.kind) {
        case "added":
          return `${change.address} hinzugefügt`;
        case "removed":
          return `${change.address} entfernt`;
        case "changed":
          return `${change.address} geändert (${change.fields.join(", ")})`;
        default:
          return change.kind satisfies never;
      }
    })
    .join(" · ");
}

function address(object: TemplateObject): string {
  return `${object.type}${String(object.address).padStart(object.type === "NC" ? 3 : 2, "0")}`;
}

type Mode =
  | { readonly kind: "list" }
  | { readonly kind: "variant" }
  | { readonly kind: "new" }
  | { readonly kind: "edit"; readonly template: ProjectTemplateDto };

/**
 * Projektvorlagen eines Projekts (FA-409 bis FA-413): Varianten von Katalogvorlagen und neue Apparate. Bearbeiten
 * nach Projektphase, Bestätigen nur Bauherr/MTE (PR-18); der Server prüft beides.
 */
export function ProjectTemplatesDialog({
  tenantId,
  project,
  onClose,
}: {
  readonly tenantId: string;
  readonly project: {
    readonly id: string;
    readonly name: string;
    readonly catalogVersionId: string | null;
  };
  readonly onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const list = useQuery(projectTemplatesQuery(tenantId, project.id));
  const back = () => setMode({ kind: "list" });
  switch (mode.kind) {
    case "variant":
      return (
        <VariantDialog
          tenantId={tenantId}
          projectId={project.id}
          catalogVersionId={project.catalogVersionId}
          onClose={back}
        />
      );
    case "new":
      return <NewApparatusDialog tenantId={tenantId} projectId={project.id} onClose={back} />;
    case "edit":
      return (
        <EditDialog
          tenantId={tenantId}
          template={
            list.data?.templates.find((entry) => entry.id === mode.template.id) ?? mode.template
          }
          onClose={back}
        />
      );
    case "list":
      return (
        <Dialog
          open
          wide
          title={`Projektvorlagen «${project.name}»`}
          onClose={onClose}
          footer={
            <>
              {list.data?.canEdit === true ? (
                <>
                  <Button onClick={() => setMode({ kind: "new" })}>Neuer Apparat</Button>
                  <Button variant="primary" onClick={() => setMode({ kind: "variant" })}>
                    Variante ableiten
                  </Button>
                </>
              ) : null}
              <Button onClick={onClose}>Schliessen</Button>
            </>
          }
        >
          {list.isError ? (
            <LoadError error={list.error} onRetry={() => void list.refetch()} />
          ) : (list.data?.templates ?? []).length === 0 ? (
            <EmptyState
              title={list.isPending ? "Wird geladen …" : "Keine Projektvorlagen"}
              text={
                list.isPending
                  ? ""
                  : "Varianten gelten nur in diesem Projekt; der Katalog bleibt unverändert (FA-412)."
              }
            />
          ) : (
            <TemplateTable
              tenantId={tenantId}
              templates={list.data?.templates ?? []}
              canEdit={list.data?.canEdit === true}
              canConfirm={list.data?.canConfirm === true}
              onEdit={(template) => setMode({ kind: "edit", template })}
            />
          )}
        </Dialog>
      );
    default:
      return mode satisfies never;
  }
}

function TemplateTable({
  tenantId,
  templates,
  canEdit,
  canConfirm,
  onEdit,
}: {
  readonly tenantId: string;
  readonly templates: ReadonlyArray<ProjectTemplateDto>;
  readonly canEdit: boolean;
  readonly canConfirm: boolean;
  readonly onEdit: (template: ProjectTemplateDto) => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [deleting, setDeleting] = useState<ProjectTemplateDto>();
  const act = useMutation({
    mutationFn: async ({
      template,
      action,
    }: {
      readonly template: ProjectTemplateDto;
      readonly action: "confirm" | "rebase" | "delete";
    }) => {
      const params = { path: { id: template.id }, header: tenantHeader(tenantId) };
      const body = { version: template.version };
      switch (action) {
        case "confirm":
          unwrap(await api.POST("/project-templates/{id}/confirm", { params, body }));
          return `${template.label} bestätigt`;
        case "rebase":
          unwrap(await api.POST("/project-templates/{id}/rebase", { params, body }));
          return `${template.label}: neuere Basis übernommen`;
        case "delete": {
          const outcome = await api.DELETE("/project-templates/{id}", {
            params: { ...params, query: body },
          });
          if (!outcome.response.ok) {
            unwrap({ ...outcome, data: undefined });
          }
          return `${template.label} gelöscht`;
        }
        default:
          return action satisfies never;
      }
    },
    onSuccess: async (text) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(text, "ok");
    },
    onError: (failure) => notify(message(failure), "bad"),
  });
  return (
    <>
      {deleting === undefined ? null : (
        <Dialog
          open
          title={`${deleting.label} löschen?`}
          onClose={() => setDeleting(undefined)}
          footer={
            <>
              <Button onClick={() => setDeleting(undefined)}>Abbrechen</Button>
              <Button
                variant="danger"
                disabled={act.isPending}
                onClick={() => {
                  act.mutate({ template: deleting, action: "delete" });
                  setDeleting(undefined);
                }}
              >
                Löschen
              </Button>
            </>
          }
        >
          <p>Kein Feldgerät nutzt diese Variante. Sie wird mit allen Revisionen gelöscht.</p>
        </Dialog>
      )}
      <TableScroll label="Projektvorlagen">
        <table className="il-table app-table">
          <thead>
            <tr>
              <th scope="col">Vorlage</th>
              <th scope="col">Titel</th>
              <th scope="col">Basis</th>
              <th scope="col">Unterschied zum Katalog</th>
              <th scope="col">Geräte</th>
              <th scope="col">Status</th>
              <th scope="col">
                <span className="il-visually-hidden">Aktionen</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {templates.map((template) => (
              <tr key={template.id}>
                <td className="il-mono app-nowrap">{template.label}</td>
                <td>{template.title}</td>
                <td>
                  {template.baseVersion === null ? (
                    <Tag>neuer Apparat</Tag>
                  ) : (
                    <>
                      V{template.baseVersion}
                      {template.latestBase === null ? null : (
                        <>
                          {" "}
                          <Flag kind="deviation">
                            Basis veraltet (V{template.latestBase.version})
                          </Flag>
                        </>
                      )}
                    </>
                  )}
                </td>
                <td>
                  {changeSummary(template.changes)}
                  {template.changes.length === 0 ? null : (
                    <span className="app-row-issue il-field-hint">
                      {changeDetails(template.changes)}
                    </span>
                  )}
                </td>
                <td>{template.deviceCount}</td>
                <td>
                  <Tag>{template.status === "confirmed" ? "bestätigt" : "offen"}</Tag>
                </td>
                <td>
                  <div className="app-actions">
                    {canEdit ? (
                      <Button size="sm" variant="ghost" onClick={() => onEdit(template)}>
                        Bearbeiten
                      </Button>
                    ) : null}
                    {canConfirm && template.status === "open" ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={act.isPending}
                        onClick={() => act.mutate({ template, action: "confirm" })}
                      >
                        Bestätigen
                      </Button>
                    ) : null}
                    {canEdit && template.latestBase !== null ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={act.isPending}
                        onClick={() => act.mutate({ template, action: "rebase" })}
                      >
                        Basis übernehmen
                      </Button>
                    ) : null}
                    {canEdit && template.deviceCount === 0 ? (
                      <IconButton
                        icon="trash"
                        size="sm"
                        danger
                        label={`${template.label} löschen`}
                        disabled={act.isPending}
                        onClick={() => setDeleting(template)}
                      />
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </>
  );
}

/** Variante einer Katalogvorlage ableiten; die Objekte passt man danach an (FA-409, FA-410). */
function VariantDialog({
  tenantId,
  projectId,
  catalogVersionId,
  onClose,
}: {
  readonly tenantId: string;
  readonly projectId: string;
  /** Gebundene Katalogversion des Projekts; ohne Bindung die neueste veröffentlichte. */
  readonly catalogVersionId: string | null;
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const current = useQuery({
    ...currentCatalogQuery(tenantId),
    enabled: catalogVersionId === null,
  });
  const bound = useQuery({
    ...catalogVersionQuery(tenantId, catalogVersionId ?? ""),
    enabled: catalogVersionId !== null,
  });
  const catalog = catalogVersionId === null ? current : bound;
  const [basePattern, setBasePattern] = useState("");
  const [error, setError] = useState<string>();
  const create = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/projects/{id}/templates", {
          params: { path: { id: projectId }, header: tenantHeader(tenantId) },
          body: { kind: "variant", basePattern },
        }),
      ),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`${created.label} angelegt; jetzt die Objekte anpassen`, "ok");
      onClose();
    },
    onError: (failure) => setError(message(failure)),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate();
  }
  const templates = catalog.data?.templates ?? [];
  return (
    <Dialog
      open
      title="Variante ableiten"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            type="submit"
            form="variant-form"
            variant="primary"
            disabled={basePattern === "" || create.isPending}
          >
            Ableiten
          </Button>
        </>
      }
    >
      <form id="variant-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <Field
          label="Katalogvorlage"
          hint="Die Variante startet mit den Objekten der Vorlage und gilt nur in diesem Projekt."
          required
          value={basePattern}
          options={[
            { value: "", label: "– bitte wählen –" },
            ...templates.map((entry) => ({
              value: entry.pattern,
              label: `${entry.pattern} ${entry.title}`,
            })),
          ]}
          onChange={(event) => setBasePattern(event.target.value)}
        />
      </form>
    </Dialog>
  );
}

const EMPTY_OBJECT: TemplateObject = {
  type: "BI",
  address: 1,
  textFix: "",
  hwPoints: {},
  gmsVisible: true,
  optional: false,
  responsibility: "P",
};

/** Neuer Apparat ohne Katalogvorlage, z. B. aus KBOB oder ETH-BACnet-Code; stellt den B4-Antrag mit (FA-411). */
function NewApparatusDialog({
  tenantId,
  projectId,
  onClose,
}: {
  readonly tenantId: string;
  readonly projectId: string;
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [fields, setFields] = useState({
    pattern: "",
    title: "",
    category: "",
    plantCode: "",
    b4SystemPart: "",
    reason: "",
  });
  const [objects, setObjects] = useState<ReadonlyArray<TemplateObject>>([EMPTY_OBJECT]);
  const [error, setError] = useState<string>();
  const set = (key: keyof typeof fields) => (value: string) =>
    setFields((current) => ({ ...current, [key]: value }));
  const create = useMutation({
    mutationFn: async () => {
      const body: NewApparatusBody = {
        kind: "new",
        pattern: fields.pattern.trim(),
        title: fields.title.trim(),
        category: fields.category.trim(),
        plantCode: Number(fields.plantCode),
        reason: fields.reason.trim(),
        objects: [...objects],
      };
      if (fields.b4SystemPart.trim() !== "") {
        body.b4SystemPart = fields.b4SystemPart.trim();
      }
      return unwrap(
        await api.POST("/projects/{id}/templates", {
          params: { path: { id: projectId }, header: tenantHeader(tenantId) },
          body,
        }),
      );
    },
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(`${created.label} angelegt; der B4-Antrag liegt bei MTE`, "ok");
      onClose();
    },
    onError: (failure) => setError(message(failure)),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ready && !create.isPending) {
      create.mutate();
    }
  }
  const pattern = parseTemplatePattern(fields.pattern.trim());
  const invalidPatternPart = pattern.ok && !b4RequestPart(pattern.value.systemPart);
  const invalidPart =
    fields.b4SystemPart.trim() !== "" && !b4RequestPart(fields.b4SystemPart.trim());
  const roomError = "Kürzel von R01 bis R99 oder Z01 bis Z99 verwenden.";
  const ready =
    pattern.ok &&
    !invalidPatternPart &&
    !invalidPart &&
    fields.title.trim() !== "" &&
    /^[1-9]\d{3}$/.test(fields.plantCode) &&
    fields.reason.trim() !== "";
  return (
    <Dialog
      open
      wide
      title="Neuer Apparat"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            type="submit"
            form="apparatus-form"
            variant="primary"
            disabled={!ready || create.isPending}
          >
            Anlegen und B4-Antrag stellen
          </Button>
        </>
      }
    >
      <form id="apparatus-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <div className="app-form-row">
          <Field
            label="Muster"
            error={invalidPatternPart ? roomError : undefined}
            hint="Anlageteil, Apparat, Position, z. B. AaaUlhNN."
            mono
            required
            maxLength={8}
            value={fields.pattern}
            onChange={(event) => set("pattern")(event.target.value)}
          />
          <Field
            label="Titel"
            required
            value={fields.title}
            onChange={(event) => set("title")(event.target.value)}
          />
          <Field
            label="Kategorie"
            value={fields.category}
            onChange={(event) => set("category")(event.target.value)}
          />
        </div>
        <div className="app-form-row">
          <Field
            label="Anlage für den B4-Antrag"
            hint="Anlagecode, z. B. 2111."
            mono
            inputMode="numeric"
            required
            maxLength={4}
            value={fields.plantCode}
            onChange={(event) => set("plantCode")(event.target.value)}
          />
          <Field
            label="Anlageteil in B4"
            hint="Ohne Angabe gilt das Muster. B4 führt Räume als R01 und Zonen als Z01."
            error={invalidPart ? roomError : undefined}
            mono
            maxLength={3}
            value={fields.b4SystemPart}
            onChange={(event) => set("b4SystemPart")(event.target.value)}
          />
        </div>
        <Field
          label="Begründung für MTE"
          hint="Woher der Apparat stammt, z. B. KBOB oder ETH-BACnet-Code."
          required
          value={fields.reason}
          onChange={(event) => set("reason")(event.target.value)}
        />
        <ObjectEditor objects={objects} onChange={setObjects} />
      </form>
    </Dialog>
  );
}

/** Objekte und Titel einer Projektvorlage ändern; die Revision steigt, Geräte zeigen «veraltet» (FA-412). */
function EditDialog({
  tenantId,
  template,
  onClose,
}: {
  readonly tenantId: string;
  readonly template: ProjectTemplateDto;
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [title, setTitle] = useState(template.title);
  const [objects, setObjects] = useState<ReadonlyArray<TemplateObject>>(template.objects);
  // Stand beim Öffnen: ändert jemand anderes die Vorlage, meldet der Server den Konflikt (FA-708).
  const [baseVersion] = useState(template.version);
  const changedElsewhere = template.version !== baseVersion;
  const [error, setError] = useState<string>();
  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PUT("/project-templates/{id}", {
          params: { path: { id: template.id }, header: tenantHeader(tenantId) },
          body: { version: baseVersion, title: title.trim(), objects: [...objects] },
        }),
      ),
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: structureKey(tenantId) });
      notify(
        template.deviceCount === 0
          ? `${saved.label} gespeichert`
          : `${saved.label} gespeichert; ${template.deviceCount} Geräte zeigen das Update`,
        "ok",
      );
      onClose();
    },
    onError: (failure) => setError(message(failure)),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate();
  }
  return (
    <Dialog
      open
      wide
      title={`${template.label} bearbeiten`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            type="submit"
            form="template-form"
            variant="primary"
            disabled={
              title.trim() === "" || objects.length === 0 || changedElsewhere || save.isPending
            }
          >
            Speichern
          </Button>
        </>
      }
    >
      <form id="template-form" className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <Field
          label="Titel"
          required
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        {changedElsewhere ? (
          <p className="il-field-error" role="alert">
            Jemand hat diese Projektvorlage inzwischen geändert. Bitte schliessen und neu öffnen;
            Ihre Änderungen hier lassen sich nicht mehr speichern.
          </p>
        ) : null}
        {template.status === "confirmed" ? (
          <p className="il-field-hint">
            Nach dem Speichern ist die Variante wieder offen und wird beim Prüfen neu bestätigt
            (PR-18).
          </p>
        ) : null}
        <ObjectEditor objects={objects} onChange={setObjects} />
      </form>
    </Dialog>
  );
}

/** Objekte einer Vorlage als Tabelle: Adresse, Text-Fix, Einheit, HW-Punkte als Anzahl (PR-20), Zuständigkeit. */
function ObjectEditor({
  objects,
  onChange,
}: {
  readonly objects: ReadonlyArray<TemplateObject>;
  readonly onChange: (objects: ReadonlyArray<TemplateObject>) => void;
}) {
  // Feste Schlüssel pro Zeile: Typ oder Adresse ändern darf die Zeile nicht neu aufbauen (Fokus, WCAG 2.1.1).
  const [keys, setKeys] = useState<ReadonlyArray<number>>(() => objects.map((_, at) => at));
  const nextKey = useRef(objects.length);
  const update = (index: number, patch: Partial<TemplateObject>) =>
    onChange(objects.map((object, at) => (at === index ? { ...object, ...patch } : object)));
  const nextAddress = (type: BacnetObjectType) =>
    Math.max(
      0,
      ...objects.filter((object) => object.type === type).map((object) => object.address),
    ) + 1;
  return (
    <fieldset className="app-form app-fieldset">
      <legend className="il-panel-label">Objekte ({objects.length})</legend>
      <TableScroll label="Objekte der Vorlage">
        <table className="il-table app-table">
          <thead>
            <tr>
              <th scope="col">Typ</th>
              <th scope="col">Adr.</th>
              <th scope="col">Text-Fix</th>
              <th scope="col">Einheit</th>
              {HW.map((point) => (
                <th key={point} scope="col">
                  {point}
                </th>
              ))}
              <th scope="col">Opt.</th>
              <th scope="col">Zust.</th>
              <th scope="col">
                <span className="il-visually-hidden">Entfernen</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {objects.map((object, index) => {
              const name = address(object);
              return (
                <tr key={keys[index] ?? `extra-${index}`}>
                  <td>
                    <select
                      className="il-select"
                      aria-label={`Typ von ${name}`}
                      value={object.type}
                      onChange={(event) => {
                        const type = BACNET_OBJECT_TYPES.find(
                          (entry) => entry === event.target.value,
                        );
                        if (type !== undefined) {
                          update(index, { type, address: nextAddress(type) });
                        }
                      }}
                    >
                      {BACNET_OBJECT_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <InlineInput
                      aria-label={`Adresse von ${name}`}
                      inputMode="numeric"
                      size={3}
                      value={String(object.address)}
                      onChange={(event) =>
                        update(index, { address: Number(event.target.value) || 0 })
                      }
                    />
                  </td>
                  <td>
                    <InlineInput
                      aria-label={`Text-Fix von ${name}`}
                      value={object.textFix}
                      onChange={(event) => update(index, { textFix: event.target.value })}
                    />
                  </td>
                  <td>
                    <InlineInput
                      aria-label={`Einheit von ${name}`}
                      size={5}
                      value={object.unit ?? ""}
                      onChange={(event) =>
                        update(index, {
                          unit: event.target.value === "" ? undefined : event.target.value,
                        })
                      }
                    />
                  </td>
                  {HW.map((point) => (
                    <td key={point}>
                      <InlineInput
                        aria-label={`${point} von ${name}`}
                        inputMode="numeric"
                        size={2}
                        value={String(object.hwPoints[point] ?? 0)}
                        onChange={(event) =>
                          update(index, {
                            hwPoints: {
                              ...object.hwPoints,
                              [point]: Number(event.target.value) || 0,
                            },
                          })
                        }
                      />
                    </td>
                  ))}
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`${name} optional`}
                      checked={object.optional}
                      onChange={(event) => update(index, { optional: event.target.checked })}
                    />
                  </td>
                  <td>
                    <select
                      className="il-select"
                      aria-label={`Zuständigkeit von ${name}`}
                      value={object.responsibility}
                      onChange={(event) => {
                        const responsibility: Responsibility | undefined = RESPONSIBILITIES.find(
                          (entry) => entry === event.target.value,
                        );
                        if (responsibility !== undefined) {
                          update(index, { responsibility });
                        }
                      }}
                    >
                      {RESPONSIBILITIES.map((entry) => (
                        <option key={entry} value={entry}>
                          {entry}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <IconButton
                      icon="trash"
                      size="sm"
                      label={`${name} entfernen`}
                      onClick={() => {
                        setKeys(keys.filter((_, at) => at !== index));
                        onChange(objects.filter((_, at) => at !== index));
                      }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      <div>
        <Button
          type="button"
          size="sm"
          icon="plus"
          onClick={() => {
            setKeys([...keys, nextKey.current]);
            nextKey.current += 1;
            onChange([...objects, { ...EMPTY_OBJECT, address: nextAddress("BI") }]);
          }}
        >
          Objekt
        </Button>
      </div>
    </fieldset>
  );
}
