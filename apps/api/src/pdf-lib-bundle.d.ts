/** Das offizielle UMD-Bundle hat dieselbe API wie der Haupteinstieg. */
declare module "pdf-lib/dist/pdf-lib.min.js" {
  const bundle: typeof import("pdf-lib");
  export default bundle;
}
