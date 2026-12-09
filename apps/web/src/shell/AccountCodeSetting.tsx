import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FormEvent } from "react";
import { useState } from "react";
import { api, unwrap } from "../api/client.ts";
import { problemOf } from "../api/problem.ts";
import { Button, Field } from "../design-system/index.ts";
import { useNotify } from "../feedback/toaster.tsx";

const accountKey = ["account"] as const;

async function fetchAccount() {
  return unwrap(await api.GET("/me/account"));
}

/**
 * Kürzel des eigenen Kontos für Spalte AV im B5-Export (FA-106). Leer heisst: Teil der E-Mail vor dem @.
 */
export function AccountCodeSetting() {
  const queryClient = useQueryClient();
  const notify = useNotify();
  const account = useQuery({ queryKey: accountKey, queryFn: fetchAccount });
  const [code, setCode] = useState<string>();
  const value = code ?? account.data?.code ?? "";
  const save = useMutation({
    mutationFn: async () =>
      unwrap(await api.PATCH("/me/account", { body: { code: value.trim() } })),
    onSuccess: (data) => {
      queryClient.setQueryData(accountKey, data);
      setCode(undefined);
      notify(`Kürzel: ${data.effectiveCode}`, "ok");
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }
  return (
    <form className="app-menu-group" onSubmit={submit}>
      <Field
        label="Kürzel (Spalte AV)"
        value={value}
        maxLength={32}
        autoComplete="off"
        placeholder={account.data?.effectiveCode}
        onChange={(event) => setCode(event.target.value)}
        hint="Erscheint im B5-Export bei Ihren Änderungen."
        error={save.isError ? (problemOf(save.error)?.message ?? "Nicht gespeichert.") : undefined}
      />
      <Button type="submit" size="sm" disabled={save.isPending || code === undefined}>
        Speichern
      </Button>
    </form>
  );
}
