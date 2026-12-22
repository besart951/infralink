import { useDeviceLock } from "../../realtime/use-device-lock.ts";
import type { BacnetObjectType, Result, LockHolder } from "@infralink/domain";
import { BACNET_OBJECT_TYPES, objectAddress } from "@infralink/domain";
import { useMutation } from "@tanstack/react-query";
import type { FormState } from "../../drafts/DraftFormDialog.tsx";
import { DraftFormDialog } from "../../drafts/DraftFormDialog.tsx";
import type { FormEvent } from "react";
import { useState } from "react";
import type { DeviceDetailDto, DeviceSummaryDto } from "../../api/device-queries.ts";
import { problemOf } from "../../api/problem.ts";
import { Button, Dialog, Field } from "../../design-system/index.ts";

function failure(error: unknown): string {
  return problemOf(error)?.message ?? "Keine Verbindung. Bitte erneut versuchen.";
}

/** Löschen mit Rückfrage; der Server protokolliert die gelöschten Object Names (FA-513). */
export function DeleteDeviceDialog({
  device,
  onConfirm,
  onClose,
}: {
  readonly device: DeviceSummaryDto;
  readonly onConfirm: () => Promise<void>;
  readonly onClose: () => void;
}) {
  const remove = useMutation({ mutationFn: onConfirm, onSuccess: onClose });
  return (
    <Dialog
      open
      title="Feldgerät löschen"
      onClose={onClose}
      footer={
        <>
          <Button data-autofocus onClick={onClose}>
            Abbrechen
          </Button>
          <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {device.objectCount} Objekte löschen
          </Button>
        </>
      }
    >
      <p>
        <span className="il-mono">{device.name}</span> mit {device.objectCount} BACnet-Objekten wird
        gelöscht. Das Änderungsprotokoll behält die Object Names.
      </p>
      {remove.isError ? (
        <p className="il-field-error" role="alert">
          {failure(remove.error)}
        </p>
      ) : null}
    </Dialog>
  );
}

type FormAccess = { readonly holder: LockHolder | undefined; readonly blocked: string | undefined };

function useDeviceFormLock(
  deviceId: string,
  access: FormAccess,
  editable: boolean,
  dirty: boolean,
) {
  const enabled = editable && !access.holder && !access.blocked;
  const lock = useDeviceLock(deviceId, {
    enabled,
    keep: enabled && dirty,
    serverHolderId: access.holder?.userId,
  });
  const holder = access.holder ?? lock.deniedBy;
  const message = holder ? "Dieses Feldgerät wird bearbeitet von " + holder.name : access.blocked;
  const writable = enabled && !holder;
  return { writable, message, handlers: writable ? lock.handlers : undefined };
}

const SPEC_FIELDS = [
  ["supplier", "Lieferant"],
  ["make", "Fabrikat"],
  ["model", "Typ"],
  ["kind", "Motor/Ventil/Zusatzinfo"],
  ["size", "Grösse"],
  ["mountingLocation", "Montageort"],
  ["phases", "Phasen"],
  ["currentType", "AC/DC"],
  ["current", "Stromstärke"],
  ["power", "Leistung"],
  ["speed", "Drehzahl"],
] as const;

export type SpecificationKey = (typeof SPEC_FIELDS)[number][0];

/** Feldgeräte-Spezifikation wie Excel-Spalten AW–BG (Pflichtenheft 3.2); darf bis Phase 5 leer bleiben (FA-509). */
export function SpecificationDialog({
  access,
  detail,
  editable,
  onSave,
  onStateChange,
  onClose,
}: {
  readonly detail: DeviceDetailDto;
  readonly editable: boolean;
  readonly access: FormAccess;
  readonly onSave: (specification: Partial<Record<SpecificationKey, string>>) => Promise<void>;
  readonly onStateChange: (state: FormState) => void;
  readonly onClose: () => void;
}) {
  const [values, setValues] = useState<Readonly<Record<string, string>>>(
    detail.device.specification,
  );
  const dirty = SPEC_FIELDS.some(
    ([key]) => (values[key] ?? "") !== (detail.device.specification[key] ?? ""),
  );
  const lock = useDeviceFormLock(detail.device.id, access, editable, dirty);
  const save = useMutation({
    mutationFn: async () => {
      const cleaned: Partial<Record<SpecificationKey, string>> = {};
      for (const [key] of SPEC_FIELDS) {
        const value = values[key]?.trim() ?? "";
        if (value !== "") {
          cleaned[key] = value;
        }
      }
      await onSave(cleaned);
    },
    onSuccess: onClose,
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.writable && !save.isPending) {
      save.mutate();
    }
  }
  return (
    <DraftFormDialog
      onStateChange={onStateChange}
      dirty={dirty}
      saving={save.isPending}
      wide
      title={`Spezifikation ${detail.device.name}`}
      onClose={onClose}
      submit={
        lock.writable ? (
          <Button type="submit" form="spec-form" variant="primary" disabled={save.isPending}>
            Speichern
          </Button>
        ) : null
      }
    >
      {lock.message ? (
        <p className="il-field-hint" role="status">
          {lock.message}
        </p>
      ) : null}
      <form
        {...lock.handlers}
        inert={save.isPending}
        id="spec-form"
        className="app-form app-form-grid"
        onSubmit={submit}
      >
        <p className="il-field-error app-form-alert" role="alert">
          {save.isError ? failure(save.error) : ""}
        </p>
        {SPEC_FIELDS.map(([key, label]) =>
          lock.writable ? (
            <Field
              key={key}
              label={label}
              value={values[key] ?? ""}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
            />
          ) : (
            <p key={key}>
              <span className="il-meta-label">{label}:</span> {values[key] ?? "–"}
            </p>
          ),
        )}
      </form>
    </DraftFormDialog>
  );
}

export type BulkChange =
  | { readonly field: "gmsVisible"; readonly value: boolean }
  | { readonly field: "responsibility"; readonly value: "P" | "U" }
  | { readonly field: "notificationClass"; readonly value: number | null };

const BULK_FIELDS = [
  { value: "gmsVisible", label: "GMS sichtbar" },
  { value: "responsibility", label: "Zuständigkeit P/U" },
  { value: "notificationClass", label: "Meldeklasse (NC)" },
] as const;

/** Massenbearbeitung aller gefilterten Objekte in einem Schritt und einem Live-Ereignis (FA-514). */
export function BulkDialog({
  selected,
  total,
  onApply,
  onClose,
}: {
  readonly total: number;
  readonly selected: number | undefined;
  readonly onApply: (change: BulkChange) => Promise<Result<number, "changed">>;
  readonly onClose: () => void;
}) {
  const count = selected ?? total;
  const scope = count === 1 ? "1 Objekt" : `${count} Objekte`;
  const [field, setField] = useState<BulkChange["field"]>("gmsVisible");
  const [value, setValue] = useState("true");
  const [error, setError] = useState<string>();
  const change = (): BulkChange | undefined => {
    switch (field) {
      case "gmsVisible":
        return { field, value: value === "true" };
      case "responsibility":
        return value === "P" || value === "U" ? { field, value } : undefined;
      case "notificationClass": {
        if (value.trim() === "") {
          return { field, value: null };
        }
        const number = Number(value);
        return Number.isInteger(number) && number >= 0 && number <= 255
          ? { field, value: number }
          : undefined;
      }
      default: {
        const unknown: never = field;
        return unknown;
      }
    }
  };
  const apply = useMutation({
    mutationFn: onApply,
    onSuccess: (result) => {
      if (result.ok) {
        onClose();
      } else {
        setError(
          "Die Treffer haben sich geändert. Bitte schliessen und die Auswahl erneut prüfen.",
        );
      }
    },
    onError: (failed) => setError(failure(failed)),
  });
  const confirmChange = () => {
    const next = change();
    if (next === undefined) {
      setError("Bitte einen gültigen Wert eingeben (Meldeklasse 0–255 oder leer).");
      return;
    }
    apply.mutate(next);
  };
  return (
    <Dialog
      open
      title={`${scope} bearbeiten`}
      onRequestClose={() => {
        if (!apply.isPending) {
          onClose();
        }
      }}
      footer={
        <>
          <Button disabled={apply.isPending} onClick={onClose}>
            Abbrechen
          </Button>
          <Button variant="primary" disabled={apply.isPending} onClick={confirmChange}>
            Für {scope} setzen
          </Button>
        </>
      }
    >
      <div inert={apply.isPending} className="app-form">
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <p aria-live="polite">
          {selected === undefined
            ? `Alle ${total} Treffer`
            : `Auswahl · ${selected} von ${total} Treffern`}{" "}
          · {BULK_FIELDS.find((option) => option.value === field)?.label} →{" "}
          {field === "gmsVisible"
            ? value === "true"
              ? "Ja"
              : "Nein"
            : value.trim() || "Entfernen"}
        </p>
        <Field
          label="Feld"
          value={field}
          options={BULK_FIELDS}
          onChange={(event) => {
            const next =
              BULK_FIELDS.find((entry) => entry.value === event.target.value)?.value ??
              "gmsVisible";
            setField(next);
            setValue(next === "gmsVisible" ? "true" : next === "responsibility" ? "P" : "");
          }}
        />
        {field === "notificationClass" ? (
          <Field
            label="Neuer Wert"
            mono
            inputMode="numeric"
            hint="Leer lassen, um die Meldeklasse zu entfernen."
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        ) : (
          <Field
            label="Neuer Wert"
            value={value}
            options={
              field === "gmsVisible"
                ? [
                    { value: "true", label: "Ja" },
                    { value: "false", label: "Nein" },
                  ]
                : [
                    { value: "P", label: "P Planer" },
                    { value: "U", label: "U Unternehmer" },
                  ]
            }
            onChange={(event) => setValue(event.target.value)}
          />
        )}
      </div>
    </Dialog>
  );
}

export type CustomObject = {
  readonly type: BacnetObjectType;
  readonly address: number;
  readonly textFix: string;
};

/** Eigenes Objekt ausserhalb der Vorlage; gilt als freigabepflichtige Abweichung (FA-507, PR-18). */
export function CustomObjectDialog({
  access,
  detail,
  onSave,
  onStateChange,
  onClose,
}: {
  readonly detail: DeviceDetailDto;
  readonly access: FormAccess;
  readonly onSave: (object: CustomObject) => Promise<void>;
  readonly onStateChange: (state: FormState) => void;
  readonly onClose: () => void;
}) {
  const [type, setType] = useState<BacnetObjectType>("BV");
  const [address, setAddress] = useState("");
  const [textFix, setTextFix] = useState("");
  const [error, setError] = useState<string>();
  const dirty = address !== "" || textFix !== "" || type !== "BV";
  const lock = useDeviceFormLock(detail.device.id, access, true, dirty);
  const used = new Set(
    detail.objects.filter((object) => object.type === type).map((object) => object.address),
  );
  const save = useMutation({
    mutationFn: onSave,
    onSuccess: onClose,
    onError: (failed) => setError(failure(failed)),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!lock.writable || save.isPending) {
      return;
    }
    const number = Number(address);
    const max = type === "NC" ? 999 : 99;
    if (!Number.isInteger(number) || number < 1 || number > max) {
      setError(`Adresse 1–${max} eingeben.`);
      return;
    }
    if (used.has(number)) {
      setError(`${objectAddress(type, number)} gibt es schon (PR-12).`);
      return;
    }
    if (textFix.trim() === "") {
      setError("Text fix eingeben.");
      return;
    }
    save.mutate({ type, address: number, textFix: textFix.trim() });
  }
  return (
    <DraftFormDialog
      onStateChange={onStateChange}
      dirty={dirty}
      saving={save.isPending}
      title={`Eigenes Objekt für ${detail.device.name}`}
      onClose={onClose}
      submit={
        lock.writable ? (
          <Button type="submit" form="custom-form" variant="primary" disabled={save.isPending}>
            Hinzufügen
          </Button>
        ) : null
      }
    >
      {lock.message ? (
        <p className="il-field-hint" role="status">
          {lock.message}
        </p>
      ) : null}
      <form
        {...lock.handlers}
        inert={save.isPending || !lock.writable}
        id="custom-form"
        className="app-form"
        onSubmit={submit}
      >
        <p className="il-field-error app-form-alert" role="alert">
          {error ?? ""}
        </p>
        <p className="il-field-hint">
          Eigene Objekte sind Abweichungen von der Vorlage und brauchen eine Freigabe (PR-18).
        </p>
        <div className="app-form-row">
          <Field
            label="Typ"
            value={type}
            options={BACNET_OBJECT_TYPES.map((entry) => ({ value: entry, label: entry }))}
            onChange={(event) => {
              const next = BACNET_OBJECT_TYPES.find((entry) => entry === event.target.value);
              if (next !== undefined) {
                setType(next);
              }
            }}
          />
          <Field
            label="Adresse"
            mono
            inputMode="numeric"
            hint={type === "NC" ? "Dreistellig = Meldeklasse" : "1–99"}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
        </div>
        <Field
          label="Text fix"
          value={textFix}
          onChange={(event) => setTextFix(event.target.value)}
        />
      </form>
    </DraftFormDialog>
  );
}
