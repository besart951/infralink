export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  // Sofortiges Freigeben kann den Download in manchen Browsern abbrechen.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
