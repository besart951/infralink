import { useQuery } from "@tanstack/react-query";
import { objectPageQuery } from "../../api/device-queries.ts";
import type { ObjectQuery } from "../../api/device-queries.ts";
import { Chip } from "../../design-system/index.ts";
import type { ControllerSearch } from "./controller-search.ts";

type Props = {
  readonly tenantId: string;
  readonly controllerId: string;
  readonly filter: Omit<ObjectQuery, "offset" | "limit">;
  readonly onChange: (patch: ControllerSearch) => void;
};

// Ein PR-18-Entscheid kann eine ganze Variante betreffen. Ein Gerätefehler betrifft
// mehrere Objekte. Für die Filter zählt ausschliesslich dieselbe Auswahl wie in der Liste.
function useCount({ tenantId, controllerId, filter }: Props, flag: "deviation" | "errors") {
  const result = useQuery({
    ...objectPageQuery(tenantId, controllerId, { ...filter, [flag]: true, offset: 0, limit: 1 }),
    placeholderData: undefined,
    select: (page) => page.total,
  });
  return result.isSuccess ? ` (${result.data.toLocaleString("de-CH")})` : "";
}

export function ObjectFlagFilters(props: Props) {
  const { filter, onChange } = props;
  const deviations = useCount(props, "deviation");
  const errors = useCount(props, "errors");
  return (
    <div className="app-chips" role="group" aria-label="Weitere Objektfilter">
      <Chip
        title="Objekte mit eigenen Werten oder abweichend von der Vorlage"
        active={filter.deviation === true}
        onClick={() => onChange({ deviation: filter.deviation ? undefined : true })}
      >
        Abweichungen{deviations}
      </Chip>
      <Chip
        title="Objekte mit blockierenden Geräte- oder Objektfehlern"
        active={filter.errors === true}
        onClick={() => onChange({ errors: filter.errors ? undefined : true })}
      >
        Fehler{errors}
      </Chip>
    </div>
  );
}
