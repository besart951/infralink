import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { deviceDetailQuery } from "../../api/device-queries.ts";
import { useListDraft } from "../../drafts/use-list-draft.ts";
import { DeviceList } from "./DeviceList.tsx";
import type { DraftField } from "./device-draft.ts";
import { DEVICE, detail } from "./device.fixture.ts";

afterEach(cleanup);

const input = () => screen.getByRole("textbox", { name: /Text fix .*AO01/ });

test.each([
  ["Meins behalten", "Eigener Text"],
  ["Neuen übernehmen", "Neuer Text"],
])("T-15: %s übernimmt auch die aktuelle Geräteversion", async (choice, expected) => {
  const db = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  const controllerId = detail.device.controllerId;
  const key = deviceDetailQuery("t", controllerId, DEVICE).queryKey;
  db.setQueryData(key, detail);
  const resolve = vi.fn();
  function View() {
    const draft = useListDraft<DraftField>();
    return (
      <DeviceList
        tenantId="t"
        controllerId={controllerId}
        devices={[
          {
            ...detail.device,
            latestTemplateVersion: null,
            templateLabel: "Ventil",
            objectCount: 2,
            deviationCount: 0,
            hwObjectCount: 1,
            openPlaceholders: 0,
            b4: "ok",
            lockedBy: null,
          },
        ]}
        userId="u"
        target={undefined}
        onBack={vi.fn()}
        canEdit={detail.canEdit}
        draft={draft}
        issues={new Map()}
        actions={{
          onActive: vi.fn(),
          onAddObject: vi.fn(),
          onConflicts: vi.fn(),
          onDiscardDevice: vi.fn(),
          onDelete: vi.fn(),
          onDuplicate: vi.fn(),
          onSpec: vi.fn(),
          onTemplateUpdate: vi.fn(),
          onResolveVersion: resolve,
          onEdit: (_, id, row, field, value) => draft.set(id, row, field, value),
        }}
      />
    );
  }
  render(
    <QueryClientProvider client={db}>
      <View />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("R03Vtl32"));
  fireEvent.change(input(), { target: { value: "Eigener Text" } });
  act(() => {
    db.setQueryData(key, {
      ...detail,
      device: { ...detail.device, version: 5 },
      objects: detail.objects.map((row) =>
        row.type === "AO" ? { ...row, textFix: "Neuer Text" } : row,
      ),
    });
  });
  const action = await screen.findByRole("button", { name: choice });
  expect(resolve).not.toHaveBeenCalled();
  fireEvent.click(action);
  expect(resolve).toHaveBeenCalledWith(DEVICE, 5);
  expect(input().getAttribute("value")).toBe(expected);
});
