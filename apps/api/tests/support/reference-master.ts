import { masterWorkbook, row } from "./harness.ts";

const VALVE = { H: "P", J: "Anlageteil", K: "Ventil", N: "Aaa", O: "Vtl", P: "NN" };
const TEMP = { H: "P", J: "Anlageteil", K: "Temperatur", N: "Aaa", O: "Tem", P: "NN" };

function definition(extended: boolean): Array<Array<string>> {
  return [
    row({ ...VALVE }),
    row({ ...VALVE, S: "Stellsignal", AL: "AO01", AQ: "1", AT: "%" }),
    ...(extended ? [row({ ...VALVE, S: "Endlage", D: "Aus; Ein", AL: "BI01", AR: "1" })] : []),
    row({ ...VALVE, R: "(Optional Rueckmeldung)" }),
    row({ ...VALVE, H: "U", S: "Rueckmeldung", AL: "AI01", AS: "1", AT: "%" }),
    row({ ...TEMP }),
    row({
      ...TEMP,
      S: "Istwert",
      D: "Ausgeloest; Normal",
      E: "98",
      AN: "Alarm = High_Limit = ???",
      AL: "AI01",
      AS: "1",
      AT: "°C",
    }),
  ];
}

/**
 * Nachgebaute Mastervorlage für das Referenzprojekt 228 1111 00: Vorlagen AaaVtlNN und AaaTemNN, B4 für 2111
 * mit R01 Vtl und Zul Tem. `extended` ergänzt AaaVtlNN um BI01 (Vorlagen-Update, FA-405).
 */
export function master(extended: boolean): Promise<Buffer> {
  return masterWorkbook(referenceCatalog(extended));
}

export function referenceCatalog(extended: boolean): Parameters<typeof masterWorkbook>[0] {
  return {
    definition: definition(extended),
    systemParts: [
      ["Aaa", "Anlageteil"],
      ["RNN", "Raum"],
      ["Zul", "Zuluft"],
    ],
    apparatus: [
      ["Vtl", "Ventil"],
      ["Tem", "Temperatur"],
      ["Sol", "Solarmodul"],
    ],
    hierarchy: [
      row({ B: "2111-2299", D: "Raumautomation" }),
      row({ B: "2111", C: "RNN", F: "Vtl" }),
      row({ B: "2111", C: "Zul", F: "Tem" }),
    ],
  };
}
