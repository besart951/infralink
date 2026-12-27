import { canManageCatalog, labelIssues, renderDeviceLabel } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { deviceDetailQuery } from "../../api/device-queries.ts";
import type { DeviceDetailDto } from "../../api/device-queries.ts";
import { profilesQuery, publishProfile, labelKey } from "../../api/label-queries.ts";
import type { ProfileList, ProfileScope, PublishProfile } from "../../api/label-queries.ts";
import { sessionQuery, verifyDraftSession } from "../../api/queries.ts";
import { problemOf } from "../../api/problem.ts";
import { useMember } from "../../api/use-member.ts";
import { Button, Dialog, Tag, Toggle } from "../../design-system/index.ts";
import { DraftFormDialog } from "../../drafts/DraftFormDialog.tsx";
import { UnsavedChangesGuard } from "../../drafts/UnsavedChangesGuard.tsx";
import { LoadError } from "../../feedback/LoadError.tsx";
import { fields, LabelEditor, LabelPreview, newProfile, scopeTitle } from "./LabelEditor.tsx";

type Profile = ProfileList["profiles"][number];
type Device = DeviceDetailDto["device"];
type Edit = {
  definition: Profile["definition"];
  base: Profile | null;
  projectId: string | null;
  device: Device;
  confirmed: boolean;
};
type Props = ProfileScope & { deviceId: string };
export function DeviceLabels(scope: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        Beschriftungen anzeigen
      </Button>
      {open ? <LabelDialog scope={scope} close={() => setOpen(false)} /> : null}
    </>
  );
}
function ProfileRow({
  profile,
  device,
  project,
}: {
  profile: Profile;
  device: Device;
  project: string | null;
}) {
  const { definition: d } = profile;
  return (
    <div>
      <div className="app-label-title">
        <strong>
          {d.name} · {d.purpose}
        </strong>
        <Tag>Fassung {profile.version}</Tag>
      </div>
      <LabelPreview device={device} parts={d.parts} />
      <p>
        {d.scope === "project" ? "Projekt · " + project : scopeTitle[d.scope]} · Freigegeben am{" "}
        {new Date(profile.approvedAt).toLocaleString("de-CH", {
          dateStyle: "short",
          timeStyle: "short",
        })}
        {profile.approvedBy ? " · " + profile.approvedBy : null}
      </p>
      <small>
        {d.source.title} · {d.source.revision} · {d.source.location}
      </small>
      <details>
        <summary>Regel anzeigen</summary>
        <ol>
          {d.parts.map((part, index) => (
            <li key={index}>
              {fields[part.field]}
              {part.literal ? " «" + part.literal + "»" : ""}
              {part.before && index ? " · davor «" + part.before + "»" : ""}
              {part.digits ? " · mindestens " + part.digits + " Stellen" : ""} ·{" "}
              {part.required ? "Pflicht" : "Optional"}
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}
function Profiles({
  data,
  device,
  edit,
}: {
  data: ProfileList;
  device: Device;
  edit: ((base: Profile | null) => void) | undefined;
}) {
  const families = new Map<string, Array<Profile>>();
  for (const profile of data.profiles) {
    const releases = families.get(profile.familyId);
    if (releases) {
      releases.push(profile);
    } else {
      families.set(profile.familyId, [profile]);
    }
  }
  return (
    <div className="app-label-stack">
      <p>
        Zusatzbeschriftungen am gespeicherten Gerät v{device.version}. Der Gerätename und die
        B5-Liste bleiben unverändert.
      </p>
      {families.size === 0 ? <p>Für dieses Gerät ist noch kein Profil freigegeben.</p> : null}
      {Array.from(families, ([id, [latest, ...past]]) =>
        latest ? (
          <div key={id} className="app-label-history">
            <ProfileRow profile={latest} device={device} project={data.projectName} />
            <div className="app-label-title">
              {past.length > 0 ? (
                <details>
                  <summary>Frühere Fassungen ({past.length})</summary>
                  <p>Berechnung mit dem heutigen Gerät</p>
                  {past.map((p) => (
                    <ProfileRow key={p.id} profile={p} device={device} project={data.projectName} />
                  ))}
                </details>
              ) : null}
              {edit ? (
                <Button size="sm" onClick={() => edit(latest)}>
                  Neue Fassung anlegen
                </Button>
              ) : null}
            </div>
          </div>
        ) : null,
      )}
      {edit ? <Button onClick={() => edit(null)}>Profil anlegen</Button> : null}
    </div>
  );
}

export function LabelDialog({ scope, close }: { scope: Props; close: () => void }) {
  const { tenantId, controllerId, deviceId } = scope;
  const member = useMember(tenantId);
  const client = useQueryClient();
  const session = useQuery(sessionQuery);
  const list = useQuery(profilesQuery(scope));
  const detail = useQuery(deviceDetailQuery(tenantId, controllerId, deviceId));
  const device = detail.data?.device;
  const data = list.data;
  const [edit, setEdit] = useState<Edit>();
  const [message, notify] = useState("");
  const [dirty, setDirty] = useState(false);
  const publish = useMutation({
    mutationFn: async (body: PublishProfile) => {
      await verifyDraftSession(client, session.data);
      return publishProfile(scope, body);
    },
    onSuccess: (row) => {
      notify(row.definition.name + " · Fassung " + row.version + " freigegeben");
      setEdit(undefined);
      setDirty(false);
    },
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: labelKey(tenantId) });
    },
  });
  const manage = member !== undefined && canManageCatalog(member);
  const failed = list.isError || detail.isError;
  const retry = () => {
    void list.refetch();
    void detail.refetch();
  };
  const expired = [401, 403, 404].includes(problemOf(list.error ?? detail.error)?.status ?? 0);
  if ((failed && (!edit || expired)) || !device || !data || device.controllerId !== controllerId) {
    return (
      <Dialog open title="Beschriftungen" onRequestClose={close}>
        {list.isError || detail.isError ? (
          <LoadError error={list.error ?? detail.error} onRetry={retry} />
        ) : (
          <p role="status">Gerät und Profile werden geladen …</p>
        )}
      </Dialog>
    );
  }
  function begin(base: Profile | null) {
    if (device && data) {
      setEdit({
        base,
        projectId: data.projectId,
        device,
        definition: base?.definition ?? newProfile(),
        confirmed: false,
      });
      notify("");
      publish.reset();
    }
  }
  if (!edit) {
    return (
      <Dialog
        wide
        open
        title={"Beschriftungen · " + device.name}
        onRequestClose={close}
        footer={
          <Button variant="primary" onClick={close}>
            Fertig
          </Button>
        }
      >
        {message ? <p role="status">{message}</p> : null}
        <Profiles data={data} device={device} edit={manage ? begin : undefined} />
      </Dialog>
    );
  }
  const { base, definition: d } = edit;
  const rendered = renderDeviceLabel(edit.device, d.parts);
  const stale =
    edit.device.version !== device.version ||
    edit.device.name !== device.name ||
    (d.scope === "project" && data.projectId !== edit.projectId) ||
    Boolean(base && data.profiles.find((p) => p.familyId === base.familyId)?.id !== base.id);
  const incomplete =
    Object.keys(labelIssues(d)).length !== 0 ||
    !rendered.text.trim() ||
    rendered.missing.length > 0;
  const canSave =
    manage && !failed && edit.confirmed && !incomplete && !stale && !publish.isPending;
  function save() {
    if (!canSave || !edit) {
      return;
    }
    const body: PublishProfile = {
      projectId: d.scope === "project" ? edit.projectId : null,
      definition: d,
      confirmed: true,
      preview: { deviceId, version: edit.device.version, text: rendered.text },
    };
    if (base) {
      body.previousId = base.id;
    }
    publish.mutate(body);
  }
  return (
    <DraftFormDialog
      wide
      title={(base ? "Neue Fassung" : "Neues Profil") + " · " + edit.device.name}
      dirty={dirty}
      saving={publish.isPending}
      onClose={() => {
        setEdit(undefined);
        setDirty(false);
      }}
      submit={
        <Button variant="primary" disabled={!canSave} onClick={save}>
          Profil freigeben
        </Button>
      }
    >
      <div className="app-label-stack">
        <fieldset disabled={publish.isPending}>
          <LabelEditor
            device={edit.device}
            definition={d}
            project={data.projectName}
            revise={base !== null}
            update={(definition) => {
              publish.reset();
              setDirty(true);
              setEdit({ ...edit, definition, confirmed: false });
            }}
          />
        </fieldset>
        <label className="app-label-required">
          <Toggle
            label="Ich habe die freigegebene Quelle und die Vorschau geprüft."
            checked={edit.confirmed}
            disabled={incomplete || failed || stale || publish.isPending}
            onChange={(e) => {
              setDirty(true);
              setEdit({ ...edit, confirmed: e.currentTarget.checked });
            }}
          />
          Ich habe die freigegebene Quelle und die Vorschau geprüft.
        </label>
        {failed ? (
          <div role="alert">
            Stand nicht erreichbar. Der Entwurf bleibt offen.{" "}
            <Button onClick={retry}>Erneut laden</Button>
          </div>
        ) : null}
        {incomplete ? (
          <p>{Object.values(labelIssues(d))[0] ?? "Bitte einen gültigen Gerätewert wählen."}</p>
        ) : null}
        {stale ? (
          <p role="alert">
            Gerät, Projekt oder Fassung hat sich geändert. Entwurf prüfen und neu öffnen.
          </p>
        ) : null}
        {publish.isError ? (
          <p role="alert">{problemOf(publish.error)?.message ?? "Freigabe fehlgeschlagen."}</p>
        ) : null}
      </div>
      <UnsavedChangesGuard dirty={dirty} formSaving={publish.isPending} onDiscard={close} />
    </DraftFormDialog>
  );
}
