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
import { useNotify } from "../feedback/toaster.tsx";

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
  const [rowErrors, setRowErrors] = useState<ReadonlyMap<string, string>>(new Map());
  const [inviteOpen, setInviteOpen] = useState(false);

  const membership = tenants.data?.find((tenant) => tenant.tenantId === tenantId);
  const self: Member | undefined =
    membership === undefined || session.data === null || session.data === undefined
      ? undefined
      : {
          userId: session.data.user.id,
          companyId: membership.companyId,
          companyType: membership.companyType,
          isAdmin: membership.isAdmin,
        };
  const tenantAdmin = self !== undefined && canManageCompanies(self);

  const saveAll = useMutation({
    mutationFn: async () => {
      const rows = companies.data ?? [];
      const errors = new Map<string, string>();
      for (const [id, changes] of draft.changes) {
        const name = changes.get("name");
        const error = name === undefined ? undefined : nameError(name);
        if (error !== undefined) {
          errors.set(id, error);
        }
      }
      if (errors.size > 0) {
        return { saved: [], errors };
      }
      const saved: Array<string> = [];
      for (const [id, changes] of draft.changes) {
        const row = rows.find((company) => company.id === id);
        const name = changes.get("name");
        if (row === undefined || name === undefined) {
          continue;
        }
        const outcome = await api.PATCH("/companies/{id}", {
          params: { path: { id }, header: tenantHeader(tenantId) },
          body: { name: name.trim(), version: row.version },
        });
        try {
          unwrap(outcome);
          saved.push(id);
        } catch (error: unknown) {
          const problem = problemOf(error);
          errors.set(
            id,
            problem?.code === "VERSION_CONFLICT"
              ? "Inzwischen von jemand anderem geändert. Bitte Änderung verwerfen und neu laden."
              : (problem?.message ?? "Speichern fehlgeschlagen."),
          );
        }
      }
      return { saved, errors };
    },
    onSuccess: async ({ saved, errors }) => {
      draft.settle(saved);
      setRowErrors(errors);
      await queryClient.invalidateQueries({ queryKey: companiesQuery(tenantId).queryKey });
      if (saved.length > 0) {
        notify(`${saved.length} ${saved.length === 1 ? "Firma" : "Firmen"} gespeichert`, "ok");
      }
      if (errors.size > 0) {
        notify(
          `${errors.size} Änderung${errors.size === 1 ? "" : "en"} nicht gespeichert, siehe markierte Zeilen`,
          "bad",
        );
      }
    },
  });

  return (
    <section className="app-view" aria-labelledby="admin-title">
      <PanelHeader
        title={<span id="admin-title">Firmen und Benutzer</span>}
        subtitle={membership?.tenantName}
        actions={
          <div className="app-actions">
            {draft.dirtyCount > 0 ? (
              <Button
                variant="ghost"
                onClick={() => {
                  draft.discard();
                  setRowErrors(new Map());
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
      <UnsavedChangesGuard dirty={draft.dirtyCount > 0} />

      <h2 className="app-section-title">Firmen</h2>
      {companies.data === undefined || companies.data.length === 0 ? (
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
              const row = { name: company.name };
              const error = rowErrors.get(company.id);
              const errorId = `company-error-${company.id}`;
              return (
                <tr key={company.id}>
                  <td>
                    {tenantAdmin ? (
                      <InlineInput
                        aria-label={`Name der Firma ${company.name}`}
                        value={draft.value(company.id, row, "name")}
                        dirty={draft.isDirty(company.id, "name")}
                        aria-invalid={error === undefined ? "false" : "true"}
                        aria-describedby={error === undefined ? undefined : errorId}
                        size={Math.max(company.name.length, 16)}
                        onChange={(event) => draft.set(company.id, row, "name", event.target.value)}
                      />
                    ) : (
                      company.name
                    )}
                    {error === undefined ? null : (
                      <span id={errorId} className="il-field-error app-row-error">
                        {error}
                      </span>
                    )}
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
        <h2 className="app-section-title">Mitarbeitende</h2>
        {self?.isAdmin === true ? (
          <Button icon="plus" onClick={() => setInviteOpen(true)}>
            Einladen
          </Button>
        ) : null}
      </div>
      {members.data === undefined || members.data.length === 0 ? (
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
  const [problem, setProblem] = useState<string>();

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
      setName("");
      setEmail("");
      setIsAdmin(false);
      setProblem(undefined);
      onClose();
    },
    onError: (error: unknown) => {
      const found = problemOf(error);
      setProblem(
        found?.code === "DUPLICATE"
          ? "Diese Person ist bereits Mitglied."
          : (found?.message ?? "Einladung fehlgeschlagen."),
      );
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
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button type="submit" form={formId} variant="primary" disabled={invite.isPending}>
            Einladen
          </Button>
        </>
      }
    >
      <form id={formId} className="app-form" onSubmit={submit}>
        <Field
          label="Name"
          name="name"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Field
          label="E-Mail-Adresse"
          type="email"
          name="email"
          autoComplete="off"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={problem}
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
