import type { ServerMessage } from "@infralink/domain";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { useDeviceLock } from "./use-device-lock.ts";

const live = vi.hoisted(() => ({
  send: vi.fn(),
  cancelPendingLock: vi.fn(),
  onMessage: vi.fn<(listener: (message: ServerMessage) => void) => () => void>(() => () => {}),
}));
vi.mock("./RealtimeProvider.tsx", () => ({ useLive: () => live }));

function View({ keep }: { readonly keep: boolean }) {
  const { handlers } = useDeviceLock("d", { enabled: true, keep, serverHolderId: undefined });
  return (
    <div {...handlers}>
      <input />
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test("FA-706: Fokus schon weiter, verspätet bestätigte Sperre sofort freigeben", () => {
  render(<View keep={false} />);
  const input = screen.getByRole("textbox");
  input.focus();
  input.blur();
  expect(live.send).toHaveBeenCalledWith({ type: "lock", fieldDeviceId: "d" });
  act(() =>
    live.onMessage.mock.calls.at(-1)?.[0]({
      type: "lock-result",
      fieldDeviceId: "d",
      ok: true,
      holder: null,
    }),
  );
  expect(live.send).toHaveBeenLastCalledWith({ type: "unlock", fieldDeviceId: "d" });
});

test("FA-706: Bei inzwischen offenem Entwurf trotz Fokuswechsel bis zum Speichern behalten", () => {
  const view = render(<View keep={false} />);
  const input = screen.getByRole("textbox");
  input.focus();
  view.rerender(<View keep />);
  input.blur();
  act(() =>
    live.onMessage.mock.calls.at(-1)?.[0]({
      type: "lock-result",
      fieldDeviceId: "d",
      ok: true,
      holder: null,
    }),
  );
  expect(live.send).toHaveBeenCalledTimes(1);
  view.rerender(<View keep={false} />);
  expect(live.send).toHaveBeenLastCalledWith({ type: "unlock", fieldDeviceId: "d" });
});

test("FA-706: Zuklappen vor Sperrbestätigung meldet den Abbruch an die Verbindung", () => {
  const view = render(<View keep={false} />);
  screen.getByRole("textbox").focus();
  view.unmount();
  expect(live.cancelPendingLock).toHaveBeenCalledWith("d");
});

test("FA-706: Wiederholen fordert ohne neuen Fokus wieder die Sperre an", () => {
  const view = render(<View keep={false} />);
  view.rerender(<View keep />);
  expect(live.send).toHaveBeenCalledWith({ type: "lock", fieldDeviceId: "d" });
  act(() =>
    live.onMessage.mock.calls.at(-1)?.[0]({
      type: "lock-result",
      fieldDeviceId: "d",
      ok: true,
      holder: null,
    }),
  );
  view.rerender(<View keep={false} />);
  expect(live.send).toHaveBeenLastCalledWith({ type: "unlock", fieldDeviceId: "d" });
  view.rerender(<View keep />);
  expect(live.send).toHaveBeenLastCalledWith({ type: "lock", fieldDeviceId: "d" });
});

test("FA-706 – eine aufgeklappte Zeile gibt die Sperre des Dialogs nicht frei", () => {
  render(
    <>
      <View keep={false} />
      <View keep={false} />
    </>,
  );
  screen.getAllByRole("textbox")[1]?.focus();
  act(() => {
    for (const [receive] of live.onMessage.mock.calls) {
      receive({ type: "lock-result", fieldDeviceId: "d", ok: true, holder: null });
    }
  });
  expect(live.send).toHaveBeenCalledTimes(1);
  expect(live.send).toHaveBeenLastCalledWith({ type: "lock", fieldDeviceId: "d" });
});
