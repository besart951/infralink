import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vite-plus/test";
import { expectAccessible } from "../test/accessibility.ts";
import { SignInPage } from "./SignInPage.tsx";

afterEach(cleanup);

describe("Anmeldeseite (FA-103, WCAG 2.1 AA)", () => {
  test("Magic Link und Entra ID, ohne Verstösse gegen WCAG 2.1 AA", async () => {
    const { container } = render(<SignInPage />);
    expect(screen.getByRole("textbox", { name: /E-Mail/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Microsoft/ })).toBeTruthy();
    await expectAccessible(container);
  });
});
