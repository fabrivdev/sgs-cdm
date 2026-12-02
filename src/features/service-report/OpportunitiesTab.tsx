import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { KpiItem, KpiStrip, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { loadUnifiedCoverage } from "@/lib/unifiedCoverage";
import { BranchOpportunities, OpportunityTrend, PurchaseFrequency, ServiceContinuity } from "./OpportunityCharts";
import { customerTransitions, loadOpportunityHistory, loadOpportunityPark, opportunityParkSize, partsOpportunityFrequency } from "./opportunities";
import type { ReportWindow } from "./model";

const whole = new Intl.NumberFormat("es-PY");
const shortDate = (value: string) => value.slice(5).split("-").reverse().join("/");

function ChartPanel({ title, caption, children, empty }: { title: string; caption: string; children?: ReactNode; empty: string }) {
  return <Panel className="flex min-h-[22rem] min-w-0 flex-col">
    <SectionHeader title={title} />
    <p className="mb-3 text-xs text-muted-foreground">{caption}</p>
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
  const history = useQuery({ queryKey: ["oportunidades-historial-servicio", userId, current.from],
    queryFn: ({ signal }) => loadOpportunityHistory(current.from, signal), enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const park = useQuery({ queryKey: ["oportunidades-parque-chasis", userId], queryFn: ({ signal }) => loadOpportunityPark(signal),
    enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const parkSize = useMemo(() => park.data && opportunityParkSize(park.data), [park.data]);
  const transitions = useMemo(() => currentData.data && previousData.data && parkSize && customerTransitions(currentData.data, previousData.data, parkSize, history.data),
    [currentData.data, previousData.data, parkSize, history.data]);
  const opportunities = useMemo(() => currentData.data && park.data && parkSize && partsOpportunityFrequency(currentData.data, parkSize, park.data), [currentData.data, parkSize, park.data]);
  const priorYear = previous.from.slice(0, 4);
  const currentYear = current.from.slice(0, 4);
  if (!canSeeParts) return <p className="py-12 text-center text-sm text-muted-foreground">Oportunidades requiere acceso a Parque y Ventas de Repuestos.</p>;
  return <>
    <KpiStrip className="auto-rows-[5.25rem]">
      <KpiItem label="Primer servicio registrado" value={transitions?.gains?.first ?? "—"} />
      <KpiItem label="Recuperados de años anteriores" value={transitions?.gains?.recovered ?? "—"} />
      <KpiItem label="Sin continuidad de servicio" value={transitions?.lost ?? "—"} />
      <KpiItem label="Compraron repuestos sin servicio" value={opportunities?.clients ?? "—"}
        detail={opportunities?.clients ? `${whole.format(opportunities.repeat)} compraron en varios meses` : undefined} />
    </KpiStrip>
    <div className="grid min-w-0 gap-3 lg:grid-cols-2">
      <ChartPanel title="Continuidad del servicio" caption={history.isError ? "Historial de años anteriores no disponible" : `${priorYear} → ${currentYear} · mismo corte al ${shortDate(current.to)}`}
        empty={previousData.isError || currentData.isError || park.isError ? "No se pudo comprobar la cobertura de ambos períodos." : transitions ? "Sin clientes comparables al corte." : "Cargando cobertura…"}>
        {!!transitions?.clients && <ServiceContinuity report={transitions} priorYear={priorYear} currentYear={currentYear} />}
      </ChartPanel>
      <ChartPanel title="Frecuencia de compra de repuestos" caption={`Cantidad de clientes sin servicio · ${currentYear} al ${shortDate(current.to)}`}
        empty={currentData.isError || park.isError ? "No se pudo comprobar la cobertura." : opportunities ? "Sin clientes con esta condición." : "Cargando cobertura…"}>
        {!!opportunities?.clients && <PurchaseFrequency bands={opportunities.bands} />}
      </ChartPanel>
      <ChartPanel title="Compras de repuestos y cobertura de servicio" caption="Clientes del parque activo · acumulado desde enero hasta cada corte"
        empty={currentData.isError || park.isError ? "No se pudo comprobar la cobertura." : "Cargando cobertura…"}>
        {opportunities && <OpportunityTrend trend={opportunities.trend} />}
      </ChartPanel>
      <ChartPanel title="Oportunidad por sucursal" caption="Parque activo · porcentaje sin servicio sobre quienes compraron repuestos"
        empty={currentData.isError || park.isError ? "No se pudo comprobar la cobertura." : opportunities ? "Sin clientes con máquinas en el parque activo." : "Cargando cobertura…"}>
        {!!opportunities?.branches.length && <BranchOpportunities branches={opportunities.branches} />}
      </ChartPanel>
    </div>
  </>;
}
