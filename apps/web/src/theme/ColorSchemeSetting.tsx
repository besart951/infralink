import { useEffect, useState } from "react";
import type { ColorScheme } from "./color-scheme.ts";
import {
  currentColorScheme,
  followOtherTabs,
  setColorScheme,
  systemPrefersDark,
} from "./color-scheme.ts";

/** Darstellung im Benutzermenü: System, Hell oder Dunkel (Modern Web Guidance «dark-mode-toggle», drei Zustände). */
export function ColorSchemeSetting() {
  const [scheme, setScheme] = useState<ColorScheme>(currentColorScheme);
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => followOtherTabs(setScheme), []);
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => setSystemDark(query.matches);
    query.addEventListener("change", listener);
    return () => query.removeEventListener("change", listener);
  }, []);

  function choose(next: ColorScheme) {
    setColorScheme(next);
    setScheme(next);
  }

  const options: ReadonlyArray<{ value: ColorScheme; label: string }> = [
    { value: "light dark", label: `System (aktuell ${systemDark ? "dunkel" : "hell"})` },
    { value: "light", label: "Hell" },
    { value: "dark", label: "Dunkel" },
  ];

  return (
    <fieldset className="app-menu-group">
      <legend className="il-panel-label">Darstellung</legend>
      {options.map((option) => (
        <label key={option.value} className="app-menu-radio">
          <input
            type="radio"
            name="color-scheme"
            value={option.value}
            checked={scheme === option.value}
            onChange={() => choose(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
