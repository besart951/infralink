import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Protocol } from "../../api/inspection-queries.ts";
import { photoQuery } from "../../api/inspection-queries.ts";
import { Button, Dialog, Field } from "../../design-system/index.ts";
import { LoadError } from "../../feedback/LoadError.tsx";

export function ProofPhoto({ scope, id, label }: { scope: Protocol; id: string; label: string }) {
  const [open, show] = useState(false);

  return (
    <>
      <Button size="sm" onClick={() => show(true)}>
        Foto ansehen
      </Button>
      {open ? (
        <Dialog
          open
          title={"Prüffoto · " + label}
          onRequestClose={() => show(false)}
          footer={<Button onClick={() => show(false)}>Zur Prüfung</Button>}
        >
          <AuthorizedPhoto scope={scope} id={id} label={label} />
          <p className="app-inspect-id">Foto-ID {id}</p>
        </Dialog>
      ) : null}
    </>
  );
}
function AuthorizedPhoto({ scope, id, label }: { scope: Protocol; id: string; label: string }) {
  const image = useQuery({ ...photoQuery(scope, id), refetchOnMount: "always" });
  if (image.isPaused) {
    return <p role="status">Bitte Verbindung herstellen, um den Fotobeleg zu öffnen.</p>;
  }
  return (
    <>
      {" "}
      {image.isError ? (
        <LoadError error={image.error} onRetry={() => void image.refetch()} />
      ) : image.isFetchedAfterMount && !image.isFetching && image.data ? (
        <img
          className="app-inspect-photo"
          alt={"Prüfbeleg · " + label}
          src={"data:image/jpeg;base64," + image.data.jpeg}
        />
      ) : (
        <p role="status">Beleg wird geladen …</p>
      )}
    </>
  );
}
async function scalePhoto(file: File) {
  if (
    !["image/jpeg", "image/webp", "image/png"].includes(file.type) ||
    file.size > 30 * 1024 * 1024
  ) {
    return null;
  }
  const image = await createImageBitmap(file);
  try {
    const factor = Math.min(1, 1280 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * factor));
    canvas.height = Math.max(1, Math.round(image.height * factor));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) {
      return null;
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.55]) {
      const jpeg = canvas.toDataURL("image/jpeg", quality).split(",")[1];
      if (jpeg && jpeg.length <= 1_398_100) {
        return jpeg;
      }
    }
    return null;
  } finally {
    image.close();
  }
}
type Props = {
  jpeg: string | null;
  busy: (active: boolean) => void;
  onChange: (jpeg: string | null) => void;
};
export function PhotoInput({ jpeg, busy, onChange }: Props) {
  const [error, tell] = useState("");
  const id = useId();
  async function read(file: File) {
    busy(true);
    tell("");
    try {
      const result = await scalePhoto(file);
      if (result) {
        onChange(result);
      } else {
        tell("Bitte ein JPEG-, PNG- oder WebP-Foto bis 30 MB auswählen.");
      }
    } catch {
      tell("Bild nicht lesbar. Bitte ein anderes Foto auswählen.");
    } finally {
      busy(false);
    }
  }
  return (
    <div className="app-eng-stack">
      {!jpeg ? (
        <Field
          id={id}
          label="Foto"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hint="Optional · JPEG, PNG oder WebP bis 30 MB. Verkleinert und ohne Kameradaten gespeichert."
          {...(error ? { error } : undefined)}
          onChange={(e) => {
            const input = e.currentTarget;
            if (!("files" in input)) {
              return;
            }
            const file = input.files?.[0];
            input.value = "";
            if (file) {
              void read(file);
            }
          }}
        />
      ) : null}
      <span role="alert" className="il-visually-hidden">
        {error}
      </span>
      {jpeg ? (
        <div className="app-eng-actions">
          <img
            className="app-inspect-thumb"
            alt="Vorschau des ausgewählten Fotos"
            src={"data:image/jpeg;base64," + jpeg}
          />
          <span>Foto vorgemerkt</span>
          <Button onClick={() => onChange(null)}>Foto entfernen</Button>
        </div>
      ) : null}
    </div>
  );
}
