import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { bookQuery, estimateQuery } from "../../api/cost-queries.ts";
import type { CommercialScope } from "../../api/cost-queries.ts";
import { Button } from "../../design-system/index.ts";
import { ConflictChoices } from "../../drafts/ConflictChoices.tsx";
import type { Decisions, FieldConflict } from "../../drafts/merge-fields.ts";
import { mergeBook, mergeCalculation } from "./cost-merge.ts";
import type { BookForm, Form } from "./cost-form.ts";
import { createDraft, editBook } from "./cost-form.ts";
import { Failure } from "./cost-shared.tsx";
type Props<T> = {
  base: T;
  mine: T;
  scope: CommercialScope;
  id: string;
  version: number;
  apply: (value: T, remote: T) => void;
};
type ChoiceProps<T> = Props<T> & {
  remote: T;
  merge: (
    b: T,
    l: T,
    r: T,
    d: Decisions,
  ) => { value: T; pending: number; conflicts: Array<FieldConflict> };
  children: ReactNode;
};
function Choices<T>({ base, mine, remote, merge, apply, version, children }: ChoiceProps<T>) {
  const [decisions, choose] = useState<Decisions>({});
  const [offset, page] = useState(0);
  const { value, conflicts, pending } = merge(base, mine, remote, decisions);
  const from = offset < conflicts.length ? offset : 0;
  return (
    <div className="app-eng-stack app-eng-empty">
      <strong role="alert">
        Inzwischen liegt v{version} vor. {pending}{" "}
        {pending === 1 ? "Entscheidung" : "Entscheidungen"} offen.
      </strong>
      {children}
      <p>
        Beim Abgleich werden unabhängige Änderungen zusammengeführt. Du kannst deinen Entwurf auch
        separat als weitere Version vorbereiten. Beide Wege behalten v{version} unverändert.
      </p>
      <ConflictChoices
        decisions={decisions}
        items={conflicts.slice(from, from + 6)}
        choose={choose}
      />
      {conflicts.length > 6 ? (
        <div className="app-eng-actions">
          <Button disabled={!from} onClick={() => page(from - 6)}>
            Vorherige Konflikte
          </Button>
          <Button disabled={from + 6 >= conflicts.length} onClick={() => page(from + 6)}>
            Weitere Konflikte
          </Button>
        </div>
      ) : null}
      <div className="app-eng-actions">
        <Button disabled={pending > 0} onClick={() => apply(value, remote)}>
          Abgleich in Entwurf übernehmen
        </Button>
        <Button onClick={() => apply(mine, remote)}>Eigenen Entwurf separat weiterführen</Button>
      </div>
    </div>
  );
}
export function ConflictingBook(props: Props<BookForm>) {
  const remote = useQuery(bookQuery(props.scope, props.id));
  if (remote.isError) {
    return <Failure error={remote.error} />;
  }
  if (!remote.data) {
    return <p role="status">Preisänderungen werden geladen …</p>;
  }
  const { definition: d } = remote.data;
  return (
    <Choices {...props} remote={editBook(d)} merge={mergeBook}>
      <p>
        {d.name} · {d.source} · {d.prices.length} Preise · {d.activities.length} Leistungen
      </p>
    </Choices>
  );
}
export function ConflictingEstimate(props: Props<Form>) {
  const remote = useQuery(estimateQuery(props.scope, props.id));
  if (remote.isError) {
    return <Failure error={remote.error} />;
  }
  if (!remote.data) {
    return <p role="status">Vergleich wird geladen …</p>;
  }
  const saved = remote.data;
  return (
    <Choices {...props} remote={createDraft(saved)} merge={mergeCalculation}>
      <p>
        {saved.name} · Stichtag {saved.input.date} · {saved.by}
      </p>
    </Choices>
  );
}
