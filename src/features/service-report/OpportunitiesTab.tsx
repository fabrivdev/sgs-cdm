import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { KpiItem, KpiStrip, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { loadUnifiedCoverage } from "@/lib/unifiedCoverage";
import { cn } from "@/lib/utils";
import { customerTransitions, loadOpportunityPark, opportunityParkSize, PARK_BANDS, partsOpportunityBubbles, RELATIONSHIP } from "./opportunities";
import type { ReportWindow } from "./model";

const whole = new Intl.NumberFormat("es-PY");
const ratio = new Intl.NumberFormat("es-PY", { style: "percent", maximumFractionDigits: 0 });
const shortDate = (value: string) => value.slice(5).split("-").reverse().join("/");
const labels = ["Sin actividad", "Repuestos", "Servicio", "Ambos"];

function ChartPanel({ title, caption, children, empty }: { title: string; caption: string; children?: ReactNode; empty: string }) {
  return <Panel className="flex h-[25rem] flex-col">
    <SectionHeader title={title} />
    <p className="mb-3 text-xs text-muted-foreground">{caption}</p>
    {children ? <div className="min-h-0 flex-1 overflow-auto">{children}</div> :
      <p className="grid flex-1 place-items-center text-center text-sm text-muted-foreground">{empty}</p>}
  </Panel>;
}

function TransitionMatrix({ matrix, prior, current }: { matrix: number[][]; prior: string; current: string }) {
  return <div>
    <table className="w-full table-fixed border-separate border-spacing-1 text-center text-[10px] tabular-nums sm:text-xs" aria-label="Transiciones de posventa">
      <thead>
        <tr><th scope="col" rowSpan={2} className="align-bottom text-left text-muted-foreground">{prior} ↓</th>
          <th scope="colgroup" colSpan={4} className="text-muted-foreground">{current}</th></tr>
        <tr>{labels.map((label, index) => <th key={label} title={RELATIONSHIP[index]} scope="col" className="break-words px-0.5 pb-1 font-medium">{label}</th>)}</tr>
      </thead>
      <tbody>{matrix.map((row, from) => {
        const sum = row.reduce((total, count) => total + count, 0);
        return <tr key={labels[from]}>
          <th scope="row" className="break-words text-left font-medium" title={RELATIONSHIP[from]}>{labels[from]}</th>
          {row.map((count, to) => {
            const gain = from < 2 && to >= 2;
            const loss = from >= 2 && to < 2;
            const share = sum ? count / sum : 0;
            const fill = gain ? "var(--primary)" : loss ? "37 90% 55%" : "var(--muted-foreground)";
            return <td key={labels[to]} className="h-10 rounded px-0.5 sm:h-12"
              style={{ backgroundColor: `hsl(${fill} / ${count ? 0.10 + share * 0.26 : 0.035})` }}
              aria-label={`${RELATIONSHIP[from]} a ${RELATIONSHIP[to]}: ${whole.format(count)} clientes, ${ratio.format(share)} de la fila`}>
              {count ? <><strong className="block text-sm">{whole.format(count)}</strong><span className="text-[10px] text-muted-foreground">{ratio.format(share)}</span></> :
                <span className="text-muted-foreground">—</span>}
            </td>;
          })}
        </tr>;
      })}</tbody>
    </table>
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-primary/35" />Sumaron servicio</span>
      <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-400/35" />Sin servicio este año</span>
      <span>% sobre cada fila</span>
    </div>
  </div>;
}

function OpportunityBubbles({ bubbles }: { bubbles: ReturnType<typeof partsOpportunityBubbles>["bubbles"] }) {
  const maxMonths = Math.max(1, ...bubbles.map(row => row.months));
  const maxClients = Math.max(1, ...bubbles.map(row => row.clients));
  const rows = new Map(bubbles.map(bubble => [`${bubble.band}:${bubble.months}`, bubble.clients]));
  const maxSize = Math.min(34, 188 / maxMonths);
  return <div className="min-w-0">
    <div className="mb-1 text-[11px] text-muted-foreground">Meses con compra de repuestos</div>
    <table className="w-full table-fixed text-center text-xs tabular-nums" aria-label="Clientes por parque activo y frecuencia de compra">
      <thead className="sr-only"><tr><th scope="col">Meses con compra</th>{PARK_BANDS.map(band => <th scope="col" key={band}>{band} máquinas</th>)}</tr></thead>
      <colgroup><col className="w-7" />{PARK_BANDS.map(band => <col key={band} />)}</colgroup>
      <tbody>{Array.from({ length: maxMonths }, (_, i) => maxMonths - i).map(months => <tr key={months} className="text-[11px]" style={{ height: Math.max(16, Math.min(37, 196 / maxMonths)) }}>
        <th scope="row" className="text-right font-normal text-muted-foreground"><span className="pr-2">{months}</span></th>
        {PARK_BANDS.map((band, index) => {
          const count = rows.get(`${index}:${months}`);
            const size = count ? Math.max(9, maxSize * Math.sqrt(count / maxClients)) : 0;
          return <td key={band} className="border-b border-l border-border/65" aria-label={count ? `${whole.format(count)} clientes, ${band} máquinas, ${months} meses con compra` : undefined}>
            {count && <span className={cn("mx-auto grid place-items-center rounded-full bg-primary/25 text-[9px] font-semibold leading-none", count === maxClients && "bg-primary/45")}
              style={{ width: size, height: size }}>{whole.format(count)}</span>}
          </td>;
        })}
      </tr>)}</tbody>
      <tfoot><tr><td />{PARK_BANDS.map(band => <td key={band} className="pt-1 text-muted-foreground">{band}</td>)}</tr></tfoot>
    </table>
    <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
      <span>Máquinas activas por cliente</span><span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-primary/35" />Clientes por burbuja</span>
    </div>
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
  const opportunities = useMemo(() => currentData.data && parkSize && partsOpportunityBubbles(currentData.data, parkSize), [currentData.data, parkSize]);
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
      <ChartPanel title="Transición de clientes" caption={`${priorYear} vs. ${currentYear} · al ${shortDate(current.to)}`}
        empty={previousData.isError || currentData.isError || park.isError ? "No se pudo comprobar la cobertura de ambos períodos." : transitions ? "Sin base histórica de servicio comparable al corte." : "Cargando cobertura…"}>
        {comparable && <TransitionMatrix matrix={comparable.matrix} prior={priorYear} current={currentYear} />}
      </ChartPanel>
      <ChartPanel title="Compra de repuestos sin servicio" caption={`Clientes del parque activo · ${currentYear} al ${shortDate(current.to)}`}
        empty={currentData.isError || park.isError ? "No se pudo comprobar la cobertura." : opportunities ? "Sin clientes con esta condición." : "Cargando cobertura…"}>
        {!!opportunities?.bubbles.length && <OpportunityBubbles bubbles={opportunities.bubbles} />}
      </ChartPanel>
    </div>
  </>;
}
