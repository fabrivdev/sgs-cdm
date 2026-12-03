import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { KpiItem, KpiStrip, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { loadUnifiedCoverage } from "@/lib/unifiedCoverage";
import { BranchOpportunities, EquipmentCoverage, OpportunityTrend, ServiceContinuity } from "./OpportunityCharts";
import { coverageOrderNumbers, customerTransitions, loadOpportunityHistory, loadOpportunityPark, loadServicedChassis, opportunityParkSize, parkEquipmentCoverage, partsOpportunities } from "./opportunities";
import type { ReportWindow } from "./model";
import { reportPrintState } from "./serviceReportPrint";

const whole = new Intl.NumberFormat("es-PY");

function ChartPanel({ title, children, empty }: { title: string; children?: ReactNode; empty: string }) {
  return <Panel className="flex min-h-[22rem] min-w-0 flex-col">
    <SectionHeader title={title} />
    {children ? <div className="min-w-0 flex-1">{children}</div> :
      <p className="grid flex-1 place-items-center text-center text-sm text-muted-foreground">{empty}</p>}
  </Panel>;
}

export function OpportunitiesTab({ userId, current, previous, canSeeParts }: {
  userId?: string; current: ReportWindow; previous: ReportWindow; canSeeParts: boolean;
}) {
  const currentData = useQuery({ queryKey: ["oportunidades-repuestos-servicio", userId, current.from, current.to],
    queryFn: ({ signal }) => loadUnifiedCoverage(current.from, current.to, signal), enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const previousData = useQuery({ queryKey: ["oportunidades-repuestos-servicio", userId, previous.from, previous.to],
    queryFn: ({ signal }) => loadUnifiedCoverage(previous.from, previous.to, signal), enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const orderNumbers = useMemo(() => currentData.data && coverageOrderNumbers(currentData.data.services), [currentData.data]);
  const serviced = useQuery({ queryKey: ["oportunidades-chasis-atendidos", userId, current.from, current.to, orderNumbers],
    queryFn: ({ signal }) => loadServicedChassis(orderNumbers ?? [], signal),
    enabled: Boolean(userId && orderNumbers) && canSeeParts, staleTime: 60_000 });
  const history = useQuery({ queryKey: ["oportunidades-historial-servicio", userId, current.from],
    queryFn: ({ signal }) => loadOpportunityHistory(current.from, signal), enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const park = useQuery({ queryKey: ["oportunidades-parque-chasis", userId], queryFn: ({ signal }) => loadOpportunityPark(signal),
    enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const parkSize = useMemo(() => park.data && opportunityParkSize(park.data), [park.data]);
  const transitions = useMemo(() => currentData.data && previousData.data && parkSize && customerTransitions(currentData.data, previousData.data, parkSize, history.data),
    [currentData.data, previousData.data, parkSize, history.data]);
  const opportunities = useMemo(() => currentData.data && park.data && parkSize && partsOpportunities(currentData.data, parkSize, park.data), [currentData.data, parkSize, park.data]);
  const equipment = useMemo(() => currentData.data && park.data && serviced.data && parkEquipmentCoverage(currentData.data, park.data, serviced.data),
    [currentData.data, park.data, serviced.data]);
  const priorYear = previous.from.slice(0, 4);
  const currentYear = current.from.slice(0, 4);
  if (!canSeeParts) return <p className="py-12 text-center text-sm text-muted-foreground">Oportunidades requiere acceso a Parque y Ventas de Repuestos.</p>;
  return <>
    <span hidden data-service-print-state={reportPrintState([currentData, previousData, serviced, history, park])} />
    <KpiStrip className="auto-rows-[5.25rem]">
      <KpiItem label="Primer servicio registrado" value={transitions?.gains?.first ?? "—"} />
      <KpiItem label="Recuperados de años anteriores" value={transitions?.gains?.recovered ?? "—"} />
      <KpiItem label="Sin continuidad de servicio" value={transitions?.lost ?? "—"} />
      <KpiItem label="Compraron repuestos sin servicio" value={opportunities?.clients ?? "—"}
        detail={opportunities?.clients ? `${whole.format(opportunities.repeat)} compraron en varios meses` : undefined} />
    </KpiStrip>
    <div className="grid min-w-0 gap-3 lg:grid-cols-2" data-service-print-grid>
      <ChartPanel title="Continuidad del servicio"
        empty={previousData.isError || currentData.isError || park.isError ? "No se pudo comprobar la cobertura de ambos períodos." : transitions ? "Sin clientes comparables al corte." : "Cargando cobertura…"}>
        {!!transitions?.clients && <ServiceContinuity report={transitions} priorYear={priorYear} currentYear={currentYear} />}
      </ChartPanel>
      <ChartPanel title="Máquinas atendidas por tipo"
        empty={currentData.isError || park.isError || serviced.isError ? "No se pudo comprobar la atención por chasis." :
          equipment ? "Sin máquinas con cobertura verificable." : "Cargando cobertura…"}>
        {!!equipment?.length && <EquipmentCoverage equipment={equipment} />}
      </ChartPanel>
      <ChartPanel title="Compras de repuestos y cobertura de servicio"
        empty={currentData.isError || park.isError ? "No se pudo comprobar la cobertura." : "Cargando cobertura…"}>
        {opportunities && <OpportunityTrend trend={opportunities.trend} />}
      </ChartPanel>
      <ChartPanel title="Oportunidad por sucursal"
        empty={currentData.isError || park.isError ? "No se pudo comprobar la cobertura." : opportunities ? "Sin clientes con máquinas en el parque activo." : "Cargando cobertura…"}>
        {!!opportunities?.branches.length && <BranchOpportunities branches={opportunities.branches} />}
      </ChartPanel>
    </div>
  </>;
}
