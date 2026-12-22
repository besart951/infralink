import { useId } from "react";
import { Button, Field } from "../design-system/index.ts";

/** FA-203: Eine Übernahme ist eine einmalige, bewusste Eingabe. */
export function PlantLocationField({
  cabinetLocation,
  value,
  onChange,
}: {
  readonly cabinetLocation: string | null;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const roomId = useId();
  const location = cabinetLocation?.trim();
  return (
    <>
      <Field
        id={roomId}
        label="Anlagenstandort"
        mono
        hint="Raum-Nr. der Anlage, z. B. 0-221B. Bei unbekanntem Standort leer lassen."
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {location && !value.trim() ? (
        <div>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onChange(location);
              document.getElementById(roomId)?.focus();
            }}
          >
            Übernehmen (Schrankstandort {location})
          </Button>
        </div>
      ) : null}
    </>
  );
}
