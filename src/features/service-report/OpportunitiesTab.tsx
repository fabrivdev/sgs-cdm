import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { KpiItem, KpiStrip, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { loadUnifiedCoverage } from "@/lib/unifiedCoverage";
import { cn } from "@/lib/utils";
import { customerTransitions, loadOpportunityPark, opportunityParkSize, partsOpportunityFrequency, PURCHASE_FREQUENCY } from "./opportunities";
import type { ReportWindow } from "./model";

const whole = new Intl.NumberFormat("es-PY");
const ratio = new Intl.NumberFormat("es-PY", { style: "percent", maximumFractionDigits: 1 });
const shortDate = (value: string) => value.slice(5).split("-").reverse().join("/");
const frequencyColors = ["bg-slate-400/65", "bg-sky-600/75", "bg-primary"];

function ChartPanel({ title, caption, children, empty }: { title: string; caption: string; children?: ReactNode; empty: string }) {
  return <Panel className="flex h-[22rem] flex-col">
    <SectionHeader title={title} />
    <p className="mb-3 text-xs text-muted-foreground">{caption}</p>
    {children ? <div className="min-h-0 flex-1 overflow-auto">{children}</div> :
      <p className="grid flex-1 place-items-center text-center text-sm text-muted-foreground">{empty}</p>}
  </Panel>;
}

function ServiceContinuity({ report, priorYear }: { report: ReturnType<typeof customerTransitions>; priorYear: string }) {
  const cohorts = [
    { label: `Con servicio en ${priorYear}`, yes: report.stayed, no: report.lost, yesLabel: "Mantuvieron el servicio", noLabel: "Sin servicio este año", noColor: "bg-amber-500/65" },
    { label: `Sin servicio en ${priorYear}`, yes: report.gained, no: report.neither, yesLabel: "Sumaron servicio", noLabel: "Siguen sin servicio", noColor: "bg-muted-foreground/30" },
  ];
  return <div className="grid h-full content-start gap-3 pt-1 sm:gap-4">
    {cohorts.map(cohort => {
      const base = cohort.yes + cohort.no;
      const share = base ? cohort.yes / base : 0;
      const displayShare = Math.round(share * 1000) / 1000;
      return <div key={cohort.label} className="rounded-md border px-3 py-3">
        <div className="mb-2 flex items-baseline justify-between gap-2 text-xs">
          <h3 className="font-semibold">{cohort.label}</h3>
          <span className="text-muted-foreground">{whole.format(base)} clientes</span>
        </div>
        {base ? <>
          <div className="flex h-3 overflow-hidden rounded bg-muted" aria-hidden="true">
            <span className="bg-primary" style={{ width: `${share * 100}%` }} />
            <span className={cohort.noColor} style={{ width: `${(1 - share) * 100}%` }} />
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
            <div>
              <dt className="flex items-baseline gap-1.5"><span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-sm bg-primary" />{cohort.yesLabel}</dt>
              <dd className="font-semibold tabular-nums">{whole.format(cohort.yes)} <span className="font-normal text-muted-foreground">· {ratio.format(displayShare)}</span></dd>
            </div>
            <div>
              <dt className="flex items-baseline gap-1.5"><span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-sm", cohort.noColor)} />{cohort.noLabel}</dt>
              <dd className="font-semibold tabular-nums">{whole.format(cohort.no)} <span className="font-normal text-muted-foreground">· {ratio.format(1 - displayShare)}</span></dd>
            </div>
          </dl>
        </> : <p className="py-2 text-xs text-muted-foreground">Sin clientes en este grupo.</p>}
      </div>;
    })}
  </div>;
}

function PurchaseFrequency({ bands }: { bands: ReturnType<typeof partsOpportunityFrequency>["bands"] }) {
  const scale = Math.max(1, ...bands.map(band => band.total));
  return <div>
    <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {PURCHASE_FREQUENCY.map((label, index) => <span key={label} className="inline-flex items-center gap-1.5">
        <span className={cn("h-2.5 w-2.5 rounded-sm", frequencyColors[index])} />{label}
      </span>)}
    </div>
    <dl aria-label="Meses de compra por tamaño del parque">
      {bands.map(band => <div key={band.label} className="grid min-h-12 grid-cols-[5.75rem_minmax(0,1fr)_4.75rem] items-center gap-2 border-t py-2 text-xs sm:grid-cols-[7rem_minmax(0,1fr)_5.75rem] sm:gap-3">
        <dt className="font-medium">{band.label}</dt>
        <dd className="flex h-5 overflow-hidden rounded bg-muted"
          aria-label={band.counts.map((count, index) => `${PURCHASE_FREQUENCY[index]}: ${whole.format(count)} clientes`).join(", ")}>
          {band.counts.map((count, index) => count > 0 && <span key={PURCHASE_FREQUENCY[index]}
            className={cn("grid h-full place-items-center overflow-hidden text-[10px] font-semibold", frequencyColors[index], index > 0 && "text-white")}
            style={{ width: `${count / scale * 100}%` }} title={`${PURCHASE_FREQUENCY[index]} · ${whole.format(count)} clientes`}>
            {count / scale >= 0.13 && whole.format(count)}
          </span>)}
        </dd>
        <dd className="text-right font-semibold tabular-nums">{whole.format(band.total)} clientes</dd>
      </div>)}
    </dl>
  </div>;
}

export function OpportunitiesTab({ userId, current, previous, canSeeParts }: {
  userId?: string; current: ReportWindow; previous: ReportWindow; canSeeParts: boolean;
}) {
  const currentData = useQuery({ queryKey: ["oportunidades-repuestos-servicio", userId, current.from, current.to],
    queryFn: ({ signal }) => loadUnifiedCoverage(current.from, current.to, signal), enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const previousData = useQuery({ queryKey: ["oportunidades-repuestos-servicio", userId, previous.from, previous.to],
    queryFn: ({ signal }) => loadUnifiedCoverage(previous.from, previous.to, signal), enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const park = useQuery({ queryKey: ["oportunidades-parque-chasis", userId], queryFn: ({ signal }) => loadOpportunityPark(signal),
    enabled: Boolean(userId) && canSeeParts, staleTime: 60_000 });
  const parkSize = useMemo(() => park.data && opportunityParkSize(park.data), [park.data]);
  const transitions = useMemo(() => currentData.data && previousData.data && parkSize && customerTransitions(currentData.data, previousData.data, parkSize),
    [currentData.data, previousData.data, parkSize]);
  const opportunities = useMemo(() => currentData.data && parkSize && partsOpportunityFrequency(currentData.data, parkSize), [currentData.data, parkSize]);
  const comparable = transitions && transitions.previousServices > 0 ? transitions : undefined;
  const priorYear = previous.from.slice(0, 4);
  const currentYear = current.from.slice(0, 4);
  if (!canSeeParts) return <p className="py-12 text-center text-sm text-muted-foreground">Oportunidades requiere acceso a Parque y Ventas de Repuestos.</p>;
  return <>
    <KpiStrip className="auto-rows-[5.25rem]">
      <KpiItem label="Clientes comparables" value={comparable?.clients ?? "—"} detail="Parque activo" />
      <KpiItem label="Sumaron servicio" value={comparable?.gained ?? "—"} />
      <KpiItem label="Sin continuidad de servicio" value={comparable?.lost ?? "—"} />
      <KpiItem label="Compraron repuestos sin servicio" value={opportunities?.clients ?? "—"}
        detail={opportunities?.clients ? `${whole.format(opportunities.repeat)} compraron en varios meses` : undefined} />
    </KpiStrip>
    <div className="grid min-w-0 gap-3 lg:grid-cols-2">
      <ChartPanel title="Continuidad del servicio" caption={`${priorYear} → ${currentYear} · mismo corte al ${shortDate(current.to)}`}
        empty={previousData.isError || currentData.isError || park.isError ? "No se pudo comprobar la cobertura de ambos períodos." : transitions ? "Sin base histórica de servicio comparable al corte." : "Cargando cobertura…"}>
        {comparable && <ServiceContinuity report={comparable} priorYear={priorYear} />}
      </ChartPanel>
      <ChartPanel title="Frecuencia de compra sin servicio" caption={`Clientes que compraron repuestos · ${currentYear} al ${shortDate(current.to)}`}
        empty={currentData.isError || park.isError ? "No se pudo comprobar la cobertura." : opportunities ? "Sin clientes con esta condición." : "Cargando cobertura…"}>
        {!!opportunities?.clients && <PurchaseFrequency bands={opportunities.bands} />}
      </ChartPanel>
    </div>
  </>;
}
