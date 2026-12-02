import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { KpiItem, KpiStrip, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { loadUnifiedCoverage } from "@/lib/unifiedCoverage";
import { customerRetention, loadOpportunityPark, partsWithoutService } from "./opportunities";
import { useOrdersReportQuery } from "./OrdersReportTab";
import type { ReportWindow } from "./model";

const whole = new Intl.NumberFormat("es-PY");
const ratio = new Intl.NumberFormat("es-PY", { style: "percent", maximumFractionDigits: 1 });
const date = (value: string) => value.split("-").reverse().join("/");
const top = 6;

function Ranking({ title, caption, unit, rows, empty }: {
  title: string; caption: ReactNode; unit: string;
  rows?: { id: string; name: string; value: number; secondary?: string }[]; empty: string;
}) {
  const visible = rows?.slice(0, top) ?? [];
  const max = Math.max(1, ...visible.map(row => row.value));
  return <Panel className="flex h-[22rem] flex-col">
    <SectionHeader title={title} />
    <p className="mb-2 text-xs text-muted-foreground">{caption}</p>
    {visible.length ? <dl className="min-h-0 overflow-y-auto">
      {visible.map(row => <div key={row.id} className="grid min-h-10 grid-cols-[minmax(0,1.5fr)_minmax(2rem,1fr)_auto] items-center gap-2 border-t py-1.5 text-xs sm:gap-3">
        <dt className="min-w-0 font-medium"><span className="block truncate" title={row.name}>{row.name}</span>
          {row.secondary && <span className="block text-[11px] font-normal text-muted-foreground">{row.secondary}</span>}
        </dt>
        <dd aria-hidden="true" className="h-2 rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${row.value / max * 100}%` }} /></dd>
        <dd className="min-w-[3.5rem] text-right font-semibold tabular-nums">{whole.format(row.value)} {unit}</dd>
      </div>)}
    </dl> : <p className="grid flex-1 place-items-center text-center text-sm text-muted-foreground">{empty}</p>}
  </Panel>;
}

export function OpportunitiesTab({ userId, current, previous, canSeeParts }: {
  userId?: string; current: ReportWindow; previous: ReportWindow; canSeeParts: boolean;
}) {
  const orders = useOrdersReportQuery(userId, current.to, true);
  const coverage = useQuery({ queryKey: ["oportunidades-repuestos-servicio", userId, current.from, current.to],
    queryFn: ({ signal }) => loadUnifiedCoverage(current.from, current.to, signal), enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const park = useQuery({ queryKey: ["oportunidades-parque-activo", userId], queryFn: ({ signal }) => loadOpportunityPark(signal),
    enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const retention = useMemo(() => orders.data && customerRetention(orders.data, current, previous),
    [orders.data, current, previous]);
  const opportunities = useMemo(() => coverage.data && park.data && partsWithoutService(coverage.data, park.data), [coverage.data, park.data]);
  const priorYear = previous.from.slice(0, 4);
  return <>
    <KpiStrip className="auto-rows-[5.25rem]">
      <KpiItem label={`Clientes atendidos en ${priorYear}`} value={retention?.previousCustomers ?? "—"} detail={`Al ${date(previous.to)}`} />
      <KpiItem label="Volvieron este año" value={retention?.returned ?? "—"}
        detail={retention?.previousCustomers ? ratio.format(retention.returned / retention.previousCustomers) + " de los atendidos" : undefined} />
      <KpiItem label="Pendientes de volver" value={retention?.missing.length ?? "—"} />
      {canSeeParts && <KpiItem label="Compran repuestos sin servicio" value={opportunities?.length ?? "—"} detail="Clientes con máquinas activas" />}
    </KpiStrip>
    <div className={canSeeParts ? "grid min-w-0 gap-3 lg:grid-cols-2" : "grid min-w-0 gap-3"}>
      <Ranking title="Clientes por recuperar" caption={`Top ${top} por órdenes cerradas en ${priorYear} · mismo corte`} unit="OS"
        rows={retention?.missing.map(row => ({ id: row.key, name: row.name, value: row.orders, secondary: `Último cierre del período anterior · ${date(row.last)}` }))}
        empty={orders.isError ? "No se pudieron consultar las órdenes." : !retention ? "Cargando órdenes…" : retention.previousCustomers ? "Todos los clientes del período anterior volvieron." : "Sin clientes atendidos en el período anterior."} />
      {canSeeParts && <Ranking title="Clientes con repuestos y sin servicio" caption={`Top ${top} por máquinas activas · al ${date(current.to)}`} unit="maq."
        rows={opportunities?.map(row => ({ id: row.id, name: row.name, value: row.machines }))}
        empty={coverage.isError || park.isError ? "No se pudo comprobar la cobertura." : opportunities ? "Sin clientes con esta condición." : "Cargando cobertura y parque…"} />}
    </div>
  </>;
}
