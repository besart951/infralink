import { canGrantAdmin, canManageCompanies, memberRole } from "@infralink/domain";
import type { CompanyType, Member, Role } from "@infralink/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import type { FormEvent } from "react";
import { useState } from "react";
import { api, tenantHeader, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import { companiesQuery, membersQuery, sessionQuery, tenantsQuery } from "../api/queries.ts";
import {
  Button,
  Dialog,
  EmptyState,
  Field,
  InlineInput,
  PanelHeader,
  Tag,
  Toggle,
} from "../design-system/index.ts";
import { UnsavedChangesGuard } from "../drafts/UnsavedChangesGuard.tsx";
import { useListDraft } from "../drafts/use-list-draft.ts";
import { ExportButton } from "../exports/ExportButton.tsx";
import { useNotify } from "../feedback/toaster.tsx";
import { LoadError } from "../feedback/LoadError.tsx";

const route = getRouteApi("/m/$tenantId/verwaltung");

const COMPANY_TYPE_LABELS: Readonly<Record<CompanyType, string>> = {
  owner: "Bauherr",
  planner: "Planer",
  contractor: "Unternehmer",
};

const ROLE_LABELS: Readonly<Record<Role, string>> = {
  "tenant-admin": "Mandanten-Admin",
  owner: "Bauherr/MTE",
  "planner-admin": "Planer-Admin",
  planner: "Planer",
  "contractor-admin": "Unternehmer-Admin",
  contractor: "Unternehmer",
  "read-only": "Lesezugriff",
};

const MAX_NAME = 120;

function nameError(name: string): string | undefined {
  const trimmed = name.trim();
  if (trimmed === "") {
    return "Name fehlt. Bitte einen Firmennamen eingeben.";
  }
  return trimmed.length > MAX_NAME
    ? `Name ist zu lang (höchstens ${MAX_NAME} Zeichen).`
    : undefined;
}

/** Ergebnis einer Zeile beim Sammelspeichern: Fehlertext oder Konflikt mit dem aktuellen Serverstand. */
type RowIssue =
  | { readonly kind: "error"; readonly message: string }
  | { readonly kind: "conflict" };

/** Firmen und Mitarbeitende des Mandanten (FA-102, #29); Firmennamen mit Entwurf und «Alle speichern» (FA-554). */
export function AdministrationPage() {
  const { tenantId } = route.useParams();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const session = useQuery(sessionQuery);
  const tenants = useQuery(tenantsQuery);
  const companies = useQuery(companiesQuery(tenantId));
  const members = useQuery(membersQuery(tenantId));
  const draft = useListDraft<"name">();
  const [issues, setIssues] = useState<ReadonlyMap<string, RowIssue>>(new Map());
  const [inviteOpen, setInviteOpen] = useState(false);

  const membership = tenants.data?.find((tenant) => tenant.tenantId === tenantId);
  const user = session.data?.user;
  const self: Member | undefined =
    membership === undefined || user === undefined
      ? undefined
      : {
          userId: user.id,
          companyId: membership.companyId,
          companyType: membership.companyType,
          isAdmin: membership.isAdmin,
        };
  const tenantAdmin = self !== undefined && canManageCompanies(self);

  function forgetIssue(id: string) {
    setIssues((current) => {
      const updated = new Map(current);
      updated.delete(id);
      return updated;
    });
  }

  const saveAll = useMutation({
    mutationFn: async () => {
      const found = new Map<string, RowIssue>();
      for (const [id, row] of draft.changes) {
        const name = row.fields.get("name");
        const error = name === undefined ? undefined : nameError(name);
        if (error !== undefined) {
          found.set(id, { kind: "error", message: error });
        }
      }
      // Sammelspeichern prüft zuerst alles und sendet nur, wenn alles gültig ist (FA-554).
      if (found.size > 0) {
        return { saved: [], issues: found };
      }
      const saved: Array<string> = [];
      for (const [id, row] of draft.changes) {
        const name = row.fields.get("name");
        if (name === undefined) {
          continue;
        }
        try {
          unwrap(
            await api.PATCH("/companies/{id}", {
              params: { path: { id }, header: tenantHeader(tenantId) },
              body: { name: name.trim(), version: row.baseVersion },
            }),
          );
          saved.push(id);
        } catch (error: unknown) {
          const problem = problemOf(error);
          if (problem?.status === 401) {
            // Sitzung abgelaufen: an den globalen Handler (Anmeldung) weitergeben.
            throw error;
          }
          found.set(
            id,
            problem?.code === "VERSION_CONFLICT"
              ? { kind: "conflict" }
              : {
                  kind: "error",
                  message: problem?.message ?? "Keine Verbindung. Bitte erneut speichern.",
                },
          );
        }
      }
      return { saved, issues: found };
    },
    onSuccess: async ({ saved, issues: found }) => {
      draft.settle(saved);
      setIssues(found);
      await queryClient.invalidateQueries({ queryKey: companiesQuery(tenantId).queryKey });
      if (saved.length > 0) {
        notify(`${saved.length} ${saved.length === 1 ? "Firma" : "Firmen"} gespeichert`, "ok");
      }
      if (found.size > 0) {
        notify(
          `${found.size} Änderung${found.size === 1 ? "" : "en"} nicht gespeichert, siehe markierte Zeilen`,
          "bad",
        );
      }
    },
    onError: () => notify("Speichern fehlgeschlagen. Ihre Änderungen sind noch da.", "bad"),
  });

  return (
    <section className="app-view" aria-labelledby="admin-title">
      <title>Firmen und Benutzer · InfraLink</title>
      <PanelHeader
        title={<span id="admin-title">Firmen und Benutzer</span>}
        subtitle={membership?.tenantName}
        actions={
          <div className="app-actions">
            {tenantAdmin ? (
              <ExportButton
                tenantId={tenantId}
                label="Mandanten-Export (JSON)"
                variant="ghost"
                request={async () =>
                  unwrap(
                    await api.POST("/tenant/exports", {
                      params: { header: tenantHeader(tenantId) },
                    }),
                  )
                }
              />
            ) : null}
            {draft.dirtyCount > 0 ? (
              <Button
                variant="ghost"
                onClick={() => {
                  draft.discard();
                  setIssues(new Map());
                }}
              >
                Verwerfen
              </Button>
            ) : null}
            <Button
              variant="primary"
              disabled={draft.dirtyCount === 0 || saveAll.isPending}
              onClick={() => saveAll.mutate()}
            >
              Alle speichern{draft.dirtyCount > 0 ? ` (${draft.dirtyCount})` : ""}
            </Button>
          </div>
        }
      />
      <UnsavedChangesGuard dirty={draft.dirtyCount > 0} onDiscard={draft.discard} />

      <h2 className="il-panel-label app-section-title">Firmen</h2>
      {companies.isError ? (
        <LoadError error={companies.error} onRetry={() => void companies.refetch()} />
      ) : companies.data === undefined || companies.data.length === 0 ? (
        <EmptyState
          title="Keine Firmen"
          text={companies.isPending ? "Wird geladen …" : "Noch keine Firma erfasst."}
        />
      ) : (
        <table className="il-table app-table">
          <thead>
            <tr>
              <th scope="col">Firma</th>
              <th scope="col">Typ</th>
            </tr>
          </thead>
          <tbody>
            {companies.data.map((company) => {
              const issue = issues.get(company.id);
              const messageId = `company-issue-${company.id}`;
              const pending = draft.changes.get(company.id);
              return (
                <tr key={company.id}>
                  <td>
                    {tenantAdmin ? (
                      <InlineInput
                        aria-label={`Name der Firma ${company.name}`}
                        value={draft.value(company.id, company, "name")}
                        dirty={draft.isDirty(company.id, "name")}
                        aria-invalid={issue === undefined ? "false" : "true"}
                        aria-describedby={issue === undefined ? undefined : messageId}
                        size={Math.max(company.name.length, 16)}
                        onChange={(event) =>
                          draft.set(company.id, company, "name", event.target.value)
                        }
                      />
                    ) : (
                      company.name
                    )}
                    {issue?.kind === "error" ? (
                      <span id={messageId} className="il-field-error app-row-issue">
                        {issue.message}
                      </span>
                    ) : null}
                    {issue?.kind === "conflict" && pending !== undefined ? (
                      <span id={messageId} className="il-field-error app-row-issue">
                        Inzwischen geändert zu «{company.name}». Ihre Änderung überschreibt diesen
                        Stand nur, wenn Sie sie behalten.
                        <span className="app-row-actions">
                          <Button
                            size="sm"
                            onClick={() => {
                              draft.rebase(company.id, company.version);
                              forgetIssue(company.id);
                            }}
                          >
                            Meine behalten
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              draft.discardRow(company.id);
                              forgetIssue(company.id);
                            }}
                          >
                            Serverstand übernehmen
                          </Button>
                        </span>
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <Tag>{COMPANY_TYPE_LABELS[company.type]}</Tag>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="app-section-head">
        <h2 className="il-panel-label">Mitarbeitende</h2>
        {self?.isAdmin === true ? (
          <Button icon="plus" onClick={() => setInviteOpen(true)}>
            Einladen
          </Button>
        ) : null}
      </div>
      {members.isError ? (
        <LoadError error={members.error} onRetry={() => void members.refetch()} />
      ) : members.data === undefined || members.data.length === 0 ? (
        <EmptyState
          title="Keine Mitarbeitenden"
          text={members.isPending ? "Wird geladen …" : "Noch niemand eingeladen."}
        />
      ) : (
        <table className="il-table app-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">E-Mail</th>
              <th scope="col">Firma</th>
              <th scope="col">Rolle</th>
            </tr>
          </thead>
          <tbody>
            {members.data.map((member) => (
              <tr key={member.userId}>
                <td>{member.name}</td>
                <td className="il-td-name">{member.email}</td>
                <td>
                  {companies.data?.find((company) => company.id === member.companyId)?.name ?? "–"}
                </td>
                <td>{ROLE_LABELS[memberRole(member.companyType, member.isAdmin)]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {self === undefined ? null : (
        <InviteDialog
          open={inviteOpen}
          tenantId={tenantId}
          self={self}
          companies={(companies.data ?? []).filter(
            (company) => tenantAdmin || company.id === self.companyId,
          )}
          onClose={() => setInviteOpen(false)}
        />
      )}
    </section>
  );
}

type InviteProps = {
  readonly open: boolean;
  readonly tenantId: string;
  readonly self: Member;
  readonly companies: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly onClose: () => void;
};

function InviteDialog({ open, tenantId, self, companies, onClose }: InviteProps) {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [emailError, setEmailError] = useState<string>();
  const [generalError, setGeneralError] = useState<string>();

  function close() {
    setName("");
    setEmail("");
    setCompanyId("");
    setIsAdmin(false);
    setEmailError(undefined);
    setGeneralError(undefined);
    onClose();
  }

  const invite = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/members", {
          params: { header: tenantHeader(tenantId) },
          body: {
            name: name.trim(),
            email: email.trim(),
            companyId: companyId || (companies[0]?.id ?? ""),
            isAdmin,
          },
        }),
      ),
    onSuccess: async (member) => {
      await queryClient.invalidateQueries({ queryKey: membersQuery(tenantId).queryKey });
      notify(`«${member.name}» eingeladen; der Anmeldelink ist unterwegs`, "ok");
      close();
    },
    onError: (error: unknown) => {
      const found = problemOf(error);
      if (found?.code === "DUPLICATE") {
        setEmailError("Diese Person ist bereits Mitglied dieses Mandanten.");
        setGeneralError(undefined);
        document.querySelector<HTMLInputElement>("#invite-email")?.focus();
      } else {
        setEmailError(undefined);
        setGeneralError(found?.message ?? "Keine Verbindung. Bitte erneut versuchen.");
      }
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    invite.mutate();
  }

  const formId = "invite-form";
  return (
    <Dialog
      open={open}
      title="Person einladen"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Abbrechen</Button>
          <Button type="submit" form={formId} variant="primary" disabled={invite.isPending}>
            Einladen
          </Button>
        </>
      }
    >
      <form id={formId} className="app-form" onSubmit={submit}>
        <p className="il-field-error app-form-alert" role="alert">
          {generalError ?? ""}
        </p>
        <Field
          label="Name"
          name="name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Field
          id="invite-email"
          label="E-Mail-Adresse"
          type="email"
          name="email"
          autoComplete="off"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={emailError}
        />
        <Field
          label="Firma"
          required
          value={companyId || (companies[0]?.id ?? "")}
          options={companies.map((company) => ({ value: company.id, label: company.name }))}
          onChange={(event) => setCompanyId(event.target.value)}
        />
        {canGrantAdmin(self) ? (
          <label className="app-toggle-row">
            <Toggle
              label="Admin der Firma"
              checked={isAdmin}
              onChange={(event) => setIsAdmin(event.target.checked)}
            />
            Admin der Firma
          </label>
        ) : null}
      </form>
    </Dialog>
  );
}
