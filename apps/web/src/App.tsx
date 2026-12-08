import { EmptyState } from "./design-system/index.ts";

export function App() {
  return (
    <div className="app-shell">
      <header className="app-header">
        <h1 className="app-brand">InfraLink</h1>
      </header>
      <nav className="app-explorer" aria-label="Explorer">
        <EmptyState
          title="Keine Gebäudegruppen"
          text="Die Struktur erscheint nach dem Import der Anlagedatenbank."
        />
      </nav>
      <main className="app-main">
        <EmptyState
          title="Nichts ausgewählt"
          text="Wähle links einen Schaltschrank oder Controller."
        />
      </main>
      <aside className="app-catalog" aria-label="Katalog">
        <EmptyState title="Vorlagen" text="Die Vorlagen-Bibliothek folgt." />
      </aside>
    </div>
  );
}
