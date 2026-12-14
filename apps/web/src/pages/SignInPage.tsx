import type { FormEvent } from "react";
import { useState } from "react";
import { authClient } from "../auth/auth-client.ts";
import { Button, Field, Icon } from "../design-system/index.ts";

type State =
  | { readonly kind: "idle" | "sending" | "sent" }
  | { readonly kind: "error"; readonly message: string };

/** Anmeldung per Magic Link oder Entra ID; nur eingeladene Konten (FA-103, ADR 0003). */
export function SignInPage({ sessionEnded = false }: { readonly sessionEnded?: boolean }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const callbackURL = `${window.location.origin}/`;

  async function requestLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState({ kind: "sending" });
    const { error } = await authClient.signIn.magicLink({ email, callbackURL });
    setState(
      error === null
        ? { kind: "sent" }
        : {
            kind: "error",
            message: "Der Link konnte nicht angefordert werden. Bitte später erneut versuchen.",
          },
    );
  }

  async function signInWithMicrosoft() {
    const { error } = await authClient.signIn.social({ provider: "microsoft", callbackURL });
    if (error !== null) {
      setState({
        kind: "error",
        message: "Die Anmeldung mit Microsoft ist hier nicht eingerichtet.",
      });
    }
  }

  return (
    <main className="app-signin">
      <div className="app-signin-panel">
        <h1 className="app-signin-title">
          <span className="app-brand-mark" aria-hidden="true">
            <Icon name="sps" />
          </span>
          InfraLink
        </h1>
        {sessionEnded ? (
          <p role="alert">
            Die Sitzung ist beendet oder hat gewechselt. Ungespeicherte Entwürfe können nicht
            wiederhergestellt werden.
          </p>
        ) : null}
        <Button variant="secondary" onClick={() => void signInWithMicrosoft()}>
          Mit FZAG-Konto anmelden (Microsoft)
        </Button>
        <p className="app-signin-or">oder mit einem Link per E-Mail</p>
        <form className="app-signin-form" onSubmit={(event) => void requestLink(event)}>
          <Field
            label="E-Mail-Adresse"
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Button type="submit" variant="primary" disabled={state.kind === "sending"}>
            Anmeldelink senden
          </Button>
        </form>
        <p className="app-signin-status" role="status">
          {state.kind === "sent"
            ? "Falls die Adresse eingeladen ist, kommt in Kürze ein Link. Er gilt 15 Minuten."
            : state.kind === "error"
              ? state.message
              : ""}
        </p>
      </div>
    </main>
  );
}
