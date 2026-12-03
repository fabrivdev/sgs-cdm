import { useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Files, Printer } from "lucide-react";
import type { SectionAction } from "@/components/exports/SectionActionsMenu";
import { TabsContent } from "@/components/ui/tabs";
import { printMarketTabs } from "@/features/mercado/marketPrint";

export const reportTabTitles = {
  servicios: "Servicios", ordenes: "Órdenes", posventa: "Atención",
  oportunidades: "Oportunidades", clientes: "Clientes", resultado: "Resultado",
} as const;
export type ReportTabId = keyof typeof reportTabTitles;
type PrintState = "ready" | "pending" | "error";

export function reportPrintState(queries: ReadonlyArray<{ isError: boolean; data: unknown }>): PrintState {
  if (queries.some(query => query.isError && query.data === undefined)) return "error";
  return queries.some(query => query.data === undefined) ? "pending" : "ready";
}

export function useServiceReportPrint(active: ReportTabId, tabs: readonly ReportTabId[], signature: string) {
  const rootRef = useRef<HTMLElement>(null);
  const [plan, setPlan] = useState<{ tabs: readonly ReportTabId[]; width: number }>();
  const currentSignature = useRef(signature);
  currentSignature.current = signature;

  const print = async (requested: readonly ReportTabId[], label: string) => {
    const root = rootRef.current;
    const activeSection = root?.querySelector<HTMLElement>(`[data-service-print-tab="${active}"]`);
    if (!root || !activeSection) throw new Error("No se encontró la pestaña del informe.");
    const width = activeSection.getBoundingClientRect().width;
    if (!width) throw new Error("El informe no está visible.");
    flushSync(() => setPlan({ tabs: requested, width }));
    try {
      const deadline = Date.now() + 125_000;
      let sections: HTMLElement[] | undefined;
      while (!sections && Date.now() < deadline) {
        if (rootRef.current !== root || currentSignature.current !== signature)
          throw new Error("Cambió el informe durante la preparación.");
        const mounted = requested.flatMap(tab => [...root.querySelectorAll<HTMLElement>(`[data-service-print-tab="${tab}"]`)]);
        if (mounted.some(section => section.matches('[data-service-print-state="error"]')
          || section.querySelector('[data-service-print-state="error"]')))
          throw new Error("Hay datos del informe que no se pudieron cargar.");
        if (mounted.length === requested.length && mounted.every(section => section.matches('[data-service-print-state="ready"]')
          && !section.querySelector('[data-service-print-state="pending"]'))) sections = mounted;
        else await new Promise(resolve => window.setTimeout(resolve, 100));
      }
      if (!sections) throw new Error("No se completó la carga de las pestañas del informe.");
      // Los gráficos responsivos terminan de medir sus contenedores después del render.
      await new Promise(resolve => window.setTimeout(resolve, 150));
      if (rootRef.current !== root || currentSignature.current !== signature)
        throw new Error("Cambió el informe durante la preparación.");
      await printMarketTabs(sections, "Informe de Servicios - " + label, "service-report");
    } finally {
      setPlan(undefined);
    }
  };

  const actions: SectionAction[] = [
    { id: "service-pdf-tab", label: "Imprimir PDF", icon: Printer, onSelect: () => print([active], reportTabTitles[active]) },
    { id: "service-pdf-all", label: "Imprimir todas las pestañas", icon: Files, onSelect: () => print(tabs, "Todas las pestañas") },
  ];
  return { rootRef, plan, actions };
}

export function ServiceReportTab({ id, active, plan, period, filters, state = "ready", children }: {
  id: ReportTabId; active: ReportTabId; plan?: { tabs: readonly ReportTabId[]; width: number };
  period: string; filters?: string; state?: PrintState; children: ReactNode;
}) {
  const offscreen = active !== id && plan?.tabs.includes(id);
  return <TabsContent value={id} forceMount={offscreen ? true : undefined} className="mt-0"
    aria-hidden={offscreen || undefined}
    style={offscreen && plan ? { position: "fixed", left: -plan.width - 20, top: 0, width: plan.width, visibility: "hidden" } : undefined}>
    <section className="space-y-3" data-service-print-tab={id} data-service-print-state={state}>
      <header hidden data-service-print-heading>
        <h1>{reportTabTitles[id]}</h1>
        <p>{period}{filters ? " · " + filters : ""}</p>
      </header>
      {children}
    </section>
  </TabsContent>;
}
