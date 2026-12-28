/** FA-825 · Nur die Kennung in einer geschützten Ablage erfassen. Keine Adressen oder Zugangsdaten. */
export function isEvidenceReference(value: string) {
  return (
    /^[\p{L}\p{N}][\p{L}\p{N}_./-]{1,118}[\p{L}\p{N}]$/u.test(value) &&
    !value.includes("..") &&
    !value.includes("//") &&
    // Ein Punkt leitet nur einen numerischen Teil der Kennung ein, etwa «Nachweis.17».
    !/\.(?![0-9]+(?:[./_-]|$))/u.test(value) &&
    !/^\d+(?:\.\d+){1,3}(?:\/|$)/u.test(value) &&
    !/^www\./i.test(value)
  );
}
