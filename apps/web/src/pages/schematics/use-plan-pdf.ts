import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useState } from "react";
import { original } from "../../api/plan-queries.ts";
import type { PlanScope } from "../../api/plan-queries.ts";
import { openPdf } from "./pdf-loader.ts";
export function usePlanPdf(scope: PlanScope) {
  const [doc, setDoc] = useState<PDFDocumentProxy>();
  const [failed, setFailed] = useState(false);
  const { tenantId, projectId, planId } = scope;
  useEffect(() => {
    const abort = new AbortController();
    let task: ReturnType<typeof openPdf> | undefined;
    void original({ tenantId, projectId, planId }, abort.signal)
      .then(async (bytes) => {
        if (abort.signal.aborted) {
          return;
        }
        task = openPdf(bytes);
        const pdf = await task.promise;
        if (!abort.signal.aborted) {
          setDoc(pdf);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setFailed(true);
        }
      });
    return () => {
      abort.abort();
      void task?.destroy();
    };
  }, [tenantId, projectId, planId]);
  return { doc, failed };
}
