import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createQueryClient } from "./query-client.ts";
import { followOtherTabs } from "./theme/color-scheme.ts";
import { createAppRouter } from "./router.tsx";
import "./design-system/index.ts";
import "./app.css";
import "./shell/workspace.css";
import "./pages/controller/controller.css";

// Popover ist erst «Newly available»; ältere Browser erhalten das Polyfill, nur wenn nötig (Modern Web Guidance).
async function supportHints() {
  if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
    await import("@oddbird/popover-polyfill");
  }
  if (!("interestForElement" in HTMLButtonElement.prototype)) {
    await import("interestfor");
  }
}
await supportHints();

const root = document.getElementById("root");
if (root === null) {
  throw new Error("Element #root fehlt in index.html");
}

followOtherTabs(() => {});

const queryClient = createQueryClient(() => {
  // Ohne Sitzung lässt sich nichts speichern; die Rückfrage bei ungespeicherten Änderungen gilt hier nicht.
  void router.navigate({ to: "/anmelden", search: { ended: true }, ignoreBlocker: true });
});
const router = createAppRouter(queryClient);

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
