import { objectAddress, searchTemplates } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useDeferredValue, useState } from "react";
import type { CatalogDto, CatalogVersionDto, TemplateDto } from "../../api/catalog-queries.ts";
import {
  catalogKey,
  catalogVersionQuery,
  catalogVersionsQuery,
} from "../../api/catalog-queries.ts";
import { api, tenantHeader, unwrap } from "../../api/client.ts";
import {
  Button,
  Dialog,
  Field,
  InlineInput,
  MetaBar,
  SearchInput,
  Tag,
  Toggle,
  TypeBadge,
} from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";
import { useNotify } from "../../feedback/toaster.tsx";
import { TableScroll } from "../../shell/TableScroll.tsx";
import { dateLabel, expectOk, failureText, rangeLabel } from "./shared.ts";

const LIST_LIMIT = 200;
const ANALOG = new Set(["AI", "AO", "AV"]);

type Props = { readonly tenantId: string; readonly manage: boolean };

/** Katalogversionen (FA-402, FA-403): Liste, neuer Entwurf, veröffentlichen, Inhalt einer Version. */
export function CatalogVersions({ tenantId, manage }: Props) {
  const versions = useQuery(catalogVersionsQuery(tenantId));
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState<string>();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const shown = selected ?? versions.data?.find((entry) => entry.status === "published")?.id;
  const [confirm, setConfirm] = useState<{
    readonly action: "publish" | "delete";
    readonly version: CatalogVersionDto;
  }>();

  const invalidate = async () => queryClient.invalidateQueries({ queryKey: catalogKey(tenantId) });
  const publish = useMutation({
    mutationFn: async (version: CatalogVersionDto) =>
      unwrap(
        await api.POST("/catalog-versions/{id}/publish", {
          params: { path: { id: version.id }, header: tenantHeader(tenantId) },
          body: { version: version.version },
        }),
      ),
    onSuccess: async (result) => {
      setError(undefined);
      setConfirm(undefined);
      await invalidate();
      notify(`«${result.label}» veröffentlicht; sie ist jetzt unveränderlich`, "ok");
    },
    onError: (failure) => {
      setConfirm(undefined);
      setError(failureText(failure));
    },
  });
  const remove = useMutation({
    mutationFn: async (version: CatalogVersionDto) => {
      expectOk(
        await api.DELETE("/catalog-versions/{id}", {
          params: { path: { id: version.id }, header: tenantHeader(tenantId) },
        }),
      );
    },
    onSuccess: async () => {
      setError(undefined);
      setSelected(undefined);
      setConfirm(undefined);
      await invalidate();
      notify("Entwurf gelöscht", "ok");
    },
    onError: (failure) => {
      setConfirm(undefined);
      setError(failureText(failure));
    },
  });

  if (versions.isError) {
    return <LoadError error={versions.error} onRetry={() => void versions.refetch()} />;
  }
  return (
    <>
      {manage ? <NewDraft tenantId={tenantId} onCreated={setSelected} /> : null}
      {error === undefined ? null : (
        <p className="il-field-error" role="alert">
          {error}
        </p>
      )}
      {versions.data === undefined ? (
        <progress aria-label="Versionen werden geladen" />
      ) : versions.data.length === 0 ? (
        <p className="app-note">
          Noch keine Katalogversion.{" "}
          {manage ? "Mastervorlage unter «Import Mastervorlage» einlesen." : ""}
        </p>
      ) : (
        <TableScroll label="Katalogversionen">
          <table className="il-table app-table">
            <caption className="il-panel-label app-caption">Katalogversionen</caption>
            <thead>
              <tr>
                <th scope="col">Nr.</th>
                <th scope="col">Bezeichnung</th>
                <th scope="col">Status</th>
                <th scope="col">Veröffentlicht</th>
                <th scope="col">Aktionen</th>
              </tr>
            </thead>
            <tbody>
              {versions.data.map((version) => (
                <tr key={version.id} aria-current={version.id === shown ? "true" : undefined}>
                  <td className="il-mono">{version.number}</td>
                  <td>{version.label}</td>
                  <td>
                    <Tag>{version.status === "draft" ? "Entwurf" : "veröffentlicht"}</Tag>
                  </td>
                  <td className="il-mono">{dateLabel(version.publishedAt)}</td>
                  <td className="app-row-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-pressed={version.id === shown}
                      aria-label={`«${version.label}» anzeigen`}
                      onClick={() => setSelected(version.id)}
                    >
                      Anzeigen
                    </Button>
                    {manage && version.status === "draft" ? (
                      <>
                        <Button
                          size="sm"
                          variant="primary"
                          aria-label={`«${version.label}» veröffentlichen`}
                          onClick={() => setConfirm({ action: "publish", version })}
                        >
                          Veröffentlichen
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Entwurf «${version.label}» löschen`}
                          onClick={() => setConfirm({ action: "delete", version })}
                        >
                          Löschen
                        </Button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {confirm === undefined ? null : (
        <Dialog
          open
          title={
            confirm.action === "publish"
              ? `«${confirm.version.label}» veröffentlichen?`
              : `Entwurf «${confirm.version.label}» löschen?`
          }
          onClose={() => setConfirm(undefined)}
          footer={
            <>
              <Button onClick={() => setConfirm(undefined)}>Abbrechen</Button>
              <Button
                variant="primary"
                disabled={publish.isPending || remove.isPending}
                onClick={() =>
                  confirm.action === "publish"
                    ? publish.mutate(confirm.version)
                    : remove.mutate(confirm.version)
                }
              >
                {confirm.action === "publish" ? "Veröffentlichen" : "Löschen"}
              </Button>
            </>
          }
        >
          <p>
            {confirm.action === "publish"
              ? "Danach ist die Version unveränderlich und gilt für neue Feldgeräte. Geräte auf älteren Vorlagenversionen erscheinen unter «Veraltete Geräte»."
              : "Der Entwurf und alle Änderungen darin gehen verloren."}
          </p>
        </Dialog>
      )}
      {shown === undefined ? null : (
        <VersionDetail key={shown} tenantId={tenantId} versionId={shown} manage={manage} />
      )}
    </>
  );
}

function NewDraft({
  tenantId,
  onCreated,
}: {
  readonly tenantId: string;
  readonly onCreated: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string>();
  const create = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/catalog-versions", {
          params: { header: tenantHeader(tenantId) },
          body: { label: label.trim() },
        }),
      ),
    onSuccess: async (result) => {
      setLabel("");
      setError(undefined);
      await queryClient.invalidateQueries({ queryKey: catalogKey(tenantId) });
      onCreated(result.id);
      notify(`Entwurf «${result.label}» angelegt`, "ok");
    },
    onError: (failure) => setError(failureText(failure)),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (label.trim() !== "") {
      create.mutate();
    }
  }
  return (
    <form className="app-form app-form-inline" aria-label="Neuer Entwurf" onSubmit={submit}>
      <Field
        label="Neuer Entwurf als Kopie der aktuellen Version"
        value={label}
        maxLength={120}
        placeholder="z. B. Master V2.2.4"
        error={error}
        onChange={(event) => setLabel(event.target.value)}
      />
      <div className="app-actions">
        <Button type="submit" disabled={label.trim() === "" || create.isPending}>
          Entwurf anlegen
        </Button>
      </div>
    </form>
  );
}

function VersionDetail({
  tenantId,
  versionId,
  manage,
}: {
  readonly tenantId: string;
  readonly versionId: string;
  readonly manage: boolean;
}) {
  const content = useQuery(catalogVersionQuery(tenantId, versionId));
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [editing, setEditing] = useState<TemplateDto>();
  if (content.isError) {
    return <LoadError error={content.error} onRetry={() => void content.refetch()} />;
  }
  if (content.data === undefined) {
    return <progress aria-label="Version wird geladen" />;
  }
  const data = content.data;
  const editable = manage && data.version.status === "draft";
  const templates = searchTemplates(data.templates, deferred);
  const needle = deferred.trim().toLowerCase();
  const combinations = data.combinations.filter(
    (entry) =>
      needle === "" ||
      `${entry.from} ${entry.systemPart}${entry.apparatus}`.toLowerCase().includes(needle),
  );
  const retiring = data.combinations.filter((entry) => entry.status === "retiring").length;
  return (
    <section className="app-report" aria-labelledby="version-title">
      <h3 id="version-title" className="app-section-title">
        {data.version.label} (Version {data.version.number}
        {data.version.status === "draft" ? ", Entwurf" : ""})
      </h3>
      <MetaBar
        items={[
          { label: "Vorlagen", value: String(data.templates.length) },
          {
            label: "B4-Kombinationen",
            value: `${data.combinations.length} · ${retiring} auslaufend`,
            tone: retiring > 0 ? "accent" : undefined,
          },
          { label: "Anlageart-Bereiche", value: String(data.plantCodeRanges.length) },
          { label: "Zustandstexte B2", value: String(data.stateTexts.length) },
          { label: "Meldeklassen B3", value: String(data.notificationClasses.length) },
        ]}
      />
      <SearchInput
        placeholder="Vorlage oder Kombination suchen, z. B. Pumpe oder 4211"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <TableScroll label="Vorlagen">
        <table className="il-table app-table">
          <caption className="il-panel-label app-caption">
            Vorlagen ({templates.length}
            {templates.length > LIST_LIMIT ? `, erste ${LIST_LIMIT}` : ""})
          </caption>
          <thead>
            <tr>
              <th scope="col">Muster</th>
              <th scope="col">Bezeichnung</th>
              <th scope="col">Kategorie</th>
              <th scope="col">Objekte</th>
              <th scope="col">Version</th>
              {editable ? <th scope="col">Bearbeiten</th> : null}
            </tr>
          </thead>
          <tbody>
            {templates.slice(0, LIST_LIMIT).map((template) => {
              const optional = template.objects.filter((object) => object.optional).length;
              return (
                <tr key={template.pattern}>
                  <td className="il-mono">{template.pattern}</td>
                  <td>{template.title}</td>
                  <td>{template.category}</td>
                  <td className="il-mono">
                    {template.objects.length - optional}
                    {optional === 0 ? "" : ` + ${optional} optional`}
                  </td>
                  <td className="il-mono">v{template.version}</td>
                  {editable ? (
                    <td>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Vorlage ${template.pattern} bearbeiten`}
                        onClick={() => setEditing(template)}
                      >
                        Bearbeiten
                      </Button>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      <Combinations tenantId={tenantId} catalog={data} rows={combinations} editable={editable} />
      {editing === undefined ? null : (
        <TemplateDialog
          tenantId={tenantId}
          versionId={versionId}
          draftVersion={data.version.version}
          template={editing}
          onClose={() => setEditing(undefined)}
        />
      )}
    </section>
  );
}

type Combination = CatalogDto["combinations"][number];

/** B4-Kombinationen; im Entwurf auslaufend setzen oder wieder aktivieren (FA-404). */
function Combinations({
  tenantId,
  catalog,
  rows,
  editable,
}: {
  readonly tenantId: string;
  readonly catalog: CatalogDto;
  readonly rows: ReadonlyArray<Combination>;
  readonly editable: boolean;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const names = new Map([
    ...catalog.systemParts.map((entry) => [`S${entry.code}`, entry.name] as const),
    ...catalog.apparatus.map((entry) => [`A${entry.code}`, entry.name] as const),
  ]);
  const setStatus = useMutation({
    mutationFn: async (entry: Combination & { readonly next: Combination["status"] }) => {
      expectOk(
        await api.PUT("/catalog-versions/{id}/combinations/status", {
          params: { path: { id: catalog.version.id }, header: tenantHeader(tenantId) },
          body: {
            from: entry.from,
            to: entry.to,
            systemPart: entry.systemPart,
            apparatus: entry.apparatus,
            status: entry.next,
            version: catalog.version.version,
          },
        }),
      );
    },
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: catalogKey(tenantId) }),
    onError: (failure) => notify(failureText(failure), "bad"),
  });
  return (
    <TableScroll label="B4-Kombinationen">
      <table className="il-table app-table">
        <caption className="il-panel-label app-caption">
          B4-Kombinationen ({rows.length}
          {rows.length > LIST_LIMIT ? `, erste ${LIST_LIMIT}` : ""})
        </caption>
        <thead>
          <tr>
            <th scope="col">Anlageart</th>
            <th scope="col">Anlageteil</th>
            <th scope="col">Apparat</th>
            <th scope="col">{editable ? "Auslaufend" : "Status"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, LIST_LIMIT).map((entry) => {
            const label = `${entry.systemPart} + ${entry.apparatus} in ${rangeLabel(entry)}`;
            return (
              <tr key={`${entry.from}-${entry.systemPart}-${entry.apparatus}`}>
                <td className="il-mono">{rangeLabel(entry)}</td>
                <td>
                  <span className="il-mono">{entry.systemPart}</span>{" "}
                  {names.get(`S${entry.systemPart}`) ?? ""}
                </td>
                <td>
                  <span className="il-mono">{entry.apparatus}</span>{" "}
                  {names.get(`A${entry.apparatus}`) ?? ""}
                </td>
                <td>
                  {editable ? (
                    <Toggle
                      label={`${label} auslaufend`}
                      checked={entry.status === "retiring"}
                      disabled={setStatus.isPending}
                      onChange={(event) =>
                        setStatus.mutate({
                          ...entry,
                          next: event.target.checked ? "retiring" : "active",
                        })
                      }
                    />
                  ) : entry.status === "retiring" ? (
                    <Tag>auslaufend</Tag>
                  ) : (
                    "aktiv"
                  )}
                  {entry.origin === "request" ? <Tag>aus Antrag</Tag> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}

type TemplateObjectDto = TemplateDto["objects"][number];

/**
 * Vorlage im Entwurf bearbeiten (FA-401, FA-408): Bezeichnung, Kategorie, pro Objekt Text-Fix, Einheit (nur
 * analog) und optional. Gespeichert wird alles zusammen.
 */
function TemplateDialog({
  tenantId,
  versionId,
  draftVersion,
  template,
  onClose,
}: {
  readonly tenantId: string;
  readonly versionId: string;
  readonly draftVersion: number;
  readonly template: TemplateDto;
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [title, setTitle] = useState(template.title);
  const [category, setCategory] = useState(template.category);
  const [objects, setObjects] = useState<ReadonlyArray<TemplateObjectDto>>(template.objects);
  const [error, setError] = useState<string>();

  function update(index: number, patch: Partial<TemplateObjectDto>) {
    setObjects(objects.map((object, at) => (at === index ? { ...object, ...patch } : object)));
  }

  const save = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.PUT("/catalog-versions/{id}/templates/{pattern}", {
          params: {
            path: { id: versionId, pattern: template.pattern },
            header: tenantHeader(tenantId),
          },
          body: {
            title: title.trim(),
            category: category.trim(),
            objects: [...objects],
            version: draftVersion,
          },
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: catalogKey(tenantId) });
      notify(`Vorlage ${template.pattern} gespeichert`, "ok");
      onClose();
    },
    onError: (failure) => setError(failureText(failure)),
  });

  return (
    <Dialog
      open
      wide
      title={`Vorlage ${template.pattern}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            variant="primary"
            disabled={title.trim() === "" || save.isPending}
            onClick={() => save.mutate()}
          >
            Speichern
          </Button>
        </>
      }
    >
      <div className="app-form">
        <div className="app-form-row">
          <Field
            label="Bezeichnung"
            value={title}
            required
            maxLength={120}
            onChange={(event) => setTitle(event.target.value)}
          />
          <Field
            label="Kategorie (Apparat)"
            value={category}
            maxLength={60}
            onChange={(event) => setCategory(event.target.value)}
          />
        </div>
        {error === undefined ? null : (
          <p className="il-field-error" role="alert">
            {error}
          </p>
        )}
        <TableScroll label="Objekte der Vorlage">
          <table className="il-table app-table">
            <caption className="il-panel-label app-caption">Objekte</caption>
            <thead>
              <tr>
                <th scope="col">Typ</th>
                <th scope="col">Adresse</th>
                <th scope="col">Text-Fix</th>
                <th scope="col">Einheit</th>
                <th scope="col">Optional</th>
              </tr>
            </thead>
            <tbody>
              {objects.map((object, index) => {
                const address = objectAddress(object.type, object.address);
                const original = template.objects[index];
                return (
                  <tr key={address}>
                    <td>
                      <TypeBadge type={object.type} />
                    </td>
                    <td className="il-mono">{address}</td>
                    <td>
                      <InlineInput
                        aria-label={`Text-Fix ${address}`}
                        value={object.textFix}
                        dirty={object.textFix !== original?.textFix}
                        maxLength={120}
                        onChange={(event) => update(index, { textFix: event.target.value })}
                      />
                    </td>
                    <td>
                      {ANALOG.has(object.type) ? (
                        <InlineInput
                          aria-label={`Einheit ${address}`}
                          value={object.unit ?? ""}
                          dirty={(object.unit ?? "") !== (original?.unit ?? "")}
                          maxLength={20}
                          className="il-mono"
                          onChange={(event) =>
                            update(index, {
                              unit: event.target.value === "" ? undefined : event.target.value,
                            })
                          }
                        />
                      ) : (
                        "–"
                      )}
                    </td>
                    <td>
                      <Toggle
                        label={`${address} optional`}
                        checked={object.optional}
                        onChange={(event) => update(index, { optional: event.target.checked })}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      </div>
    </Dialog>
  );
}
