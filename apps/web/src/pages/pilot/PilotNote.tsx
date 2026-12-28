import { useState } from "react";
import { Field } from "../../design-system/index.ts";

type Props = { readonly label: string; readonly name: string; readonly placeholder?: string };
/** FA-826 · Auch bei langen Begründungen den ganzen Text im Tab prüfen können. */
export function PilotNote({ name, label, placeholder }: Props) {
  const [value, setValue] = useState("");
  return (
    <Field
      name={name}
      label={label}
      placeholder={placeholder}
      value={value}
      onMultilineChange={setValue}
      required
      maxLength={500}
      hint={value.length > 425 ? 500 - value.length + " Zeichen übrig" : undefined}
    />
  );
}
