import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createQueryClient } from "./query-client.ts";
import { createAppRouter } from "./router.tsx";
import "./design-system/index.ts";
import "./app.css";

// Popover ist erst «Newly available»; ältere Browser erhalten das Polyfill, nur wenn nötig (Modern Web Guidance).
if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
  void import("@oddbird/popover-polyfill");
}

const root = document.getElementById("root");
if (root === null) {
  throw new Error("Element #root fehlt in index.html");
}

const queryClient = createQueryClient();
const router = createAppRouter(queryClient);

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
