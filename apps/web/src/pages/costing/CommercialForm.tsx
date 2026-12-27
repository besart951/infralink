import { createContext, use, useEffect, useMemo, useRef } from "react";
import type { ComponentProps } from "react";
import { Field } from "../../design-system/index.ts";
import type { BookForm, Form, FieldProblem } from "./cost-form.ts";
type RowFields = Readonly<Record<string, Form[keyof Form] | BookForm[keyof BookForm]>>;
function startingRows(value: BookForm | Form) {
  const result = new Map<string, RowFields>();
  result.set("", value);
  if ("activities" in value) {
    for (const r of value.prices) {
      result.set(r.id, r);
    }
    for (const r of value.activities) {
      result.set(r.id, r);
    }
  } else {
    for (const r of value.amounts) {
      result.set(r.id, r);
    }
    for (const r of value.prices) {
      result.set(r.articleId, r);
    }
    for (const r of value.work) {
      result.set(r.name, r);
    }
  }
  return result;
}
const Initial = createContext<Map<string, RowFields> | null>(null);
export const InputRow = createContext("");
export const InputProblem = createContext<FieldProblem | undefined>(undefined);
type Props = ComponentProps<"form"> & {
  origin: BookForm | Form;
  problem: FieldProblem | undefined;
};
export function CommercialForm({ origin, problem, children, ...props }: Props) {
  const element = useRef<HTMLFormElement>(null);
  const rows = useMemo(() => startingRows(origin), [origin]);
  useEffect(() => {
    if (problem) {
      element.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-problem]')?.focus();
    }
  }, [problem]);
  return (
    <Initial value={rows}>
      <InputProblem value={problem}>
        <form {...props} ref={element}>
          {children}
          {problem && !problem.name ? (
            <p role="alert" tabIndex={-1} data-problem>
              {problem.message}
            </p>
          ) : null}
        </form>
      </InputProblem>
    </Initial>
  );
}
export function CommercialField(props: ComponentProps<typeof Field>) {
  const row = use(InputRow);
  const problem = use(InputProblem);
  const original = use(Initial)?.get(row);
  const { name, value } = props;
  const before = name && original && Object.hasOwn(original, name) ? original[name] : undefined;
  const changed = Boolean(name) && value !== undefined && value !== (before ?? "");
  const message = problem?.name === name && problem?.row === row ? problem?.message : undefined;
  return <Field {...props} dirty={changed} error={message} />;
}
