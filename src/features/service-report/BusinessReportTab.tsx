import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { KpiItem, KpiStrip, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { FilterSelect } from "@/components/filters/FiltersBar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { LedgerSourceDrawer, OrdersSourceDrawer } from "./BusinessReportSources";
import { useOrdersReportQuery } from "./OrdersReportTab";
import { demandByAge, equipmentDemand, LEDGER_LINES, ledgerCalendarComplete, ledgerTotal, loadActiveEquipment, loadOperatingResult, operatingComparison, type LedgerLine, type LedgerMonth } from "./businessModel";
import { TIME_LABELS, TIME_TYPES } from "./model";

const number = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 0 });
const usd = (value: number) => (value < 0 ? "−" : "") + "$" + integer.format(Math.abs(value));
const monthDate = new Intl.DateTimeFormat("es-PY", { timeZone: "UTC", month: "short", year: "numeric" });
const monthName = (month: LedgerMonth) => monthDate.format(new Date(month.mes + "T00:00:00Z"));
const percent = (value: number | null) => value == null ? "—" : number.format(value) + " %";
const periodLabel = (month: LedgerMonth) => monthName(month) + (!ledgerCalendarComplete(month) ? " · parcial" : month.estado === "CERRADO" ? "" : " · cierre sin confirmar");
const typeColors = ["bg-primary", "bg-sky-700 dark:bg-sky-600", "bg-amber-600", "bg-orange-800 dark:bg-orange-600", "bg-muted-foreground/60"];

function BusinessPanel({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return <Panel className="flex h-[25rem] flex-col sm:h-[23rem]">
    <SectionHeader title={title} actions={actions} />
    <div className="min-h-0 min-w-0 flex-1 overflow-auto">{children}</div>
  </Panel>;
}

function SourceState({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="flex h-full min-h-24 flex-wrap content-center items-center justify-center gap-3 text-center text-sm text-muted-foreground">
    <span>{message}</span>{retry && <Button size="sm" variant="outline" onClick={retry}>Reintentar</Button>}
  </div>;
}

function LegendItem({ label, color }: { label: string; color: string }) {
  return <span className="inline-flex items-center gap-1.5">
    <span aria-hidden="true" className={cn("h-2.5 w-2.5 shrink-0 rounded-sm", color)} />{label}
  </span>;
}

type Comparison = ReturnType<typeof operatingComparison>;

function OperatingCards({ comparison }: { comparison: Comparison }) {
  const { current, previous } = comparison;
  const totals = current ? ledgerTotal(current) : undefined;
  const delta = totals && previous ? totals.result - ledgerTotal(previous).result : null;
  return <KpiStrip className="auto-rows-[5.25rem]">
    <KpiItem label="Ingresos externos" value={totals ? usd(totals.external) : "—"} detail={current ? periodLabel(current) : undefined} />
    <KpiItem label="Cargos internos" value={totals ? usd(totals.internal) : "—"} />
    <KpiItem label="Costos y gastos" value={totals ? usd(totals.costs) : "—"} />
    <KpiItem label="Resultado operativo" value={totals ? usd(totals.result) : "—"}
      tone={totals && totals.result < 0 ? "danger" : totals && totals.result > 0 ? "positive" : "default"}
      detail={delta != null && previous
        ? <span className={cn(delta < 0 && "text-destructive", delta > 0 && "text-emerald-700 dark:text-emerald-400")}>{delta > 0 ? "+" : ""}{usd(delta)} vs. {monthName(previous)}</span>
        : totals && totals.margin !== null ? "Margen " + percent(totals.margin) : undefined} />
  </KpiStrip>;
}

function OperatingChart({ comparison }: { comparison: Comparison }) {
  const { current, previous } = comparison;
  const actual = current ? ledgerTotal(current) : undefined;
  const prior = previous ? ledgerTotal(previous) : undefined;
  if (!current || !actual) return <SourceState message="Sin movimientos de Servicios en el mayor." />;
  const rows = (Object.keys(LEDGER_LINES) as LedgerLine[]).filter(key => key !== "adjustments" || actual[key] || prior?.[key]);
  const scale = Math.max(1, ...rows.flatMap(key => [Math.abs(actual[key]), Math.abs(prior?.[key] ?? 0)]));
  return <>
    <div className="mb-2 flex min-h-6 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <LegendItem label={periodLabel(current)} color="bg-primary" />
      {previous && <LegendItem label={periodLabel(previous)} color="bg-muted-foreground/45" />}
    </div>
    <dl>
      {rows.map(key => <div key={key} className="grid min-h-12 grid-cols-[minmax(6rem,0.9fr)_minmax(0,1.5fr)] items-center gap-2 border-t py-1 text-xs sm:gap-3">
        <dt className="font-medium">{LEDGER_LINES[key].label}</dt>
        <dd aria-label={periodLabel(current) + ": " + usd(actual[key]) + (previous && prior ? "; " + periodLabel(previous) + ": " + usd(prior[key]) : "")}>
          {(prior ? [actual[key], prior[key]] : [actual[key]]).map((value, index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(4.6rem,auto)] items-center gap-2 tabular-nums">
            <div className="h-1.5 rounded bg-muted" aria-hidden="true">
              <div className={cn("h-full rounded", index === 0 ? "bg-primary" : "bg-muted-foreground/45")} style={{ width: `${Math.abs(value) / scale * 100}%` }} />
            </div>
            <span className={cn("text-right", index === 0 ? "font-semibold" : "text-muted-foreground")}>{usd(value)}</span>
          </div>)}
        </dd>
      </div>)}
    </dl>
    <div className="mt-1 flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
      <span>Margen operativo</span>
      <span className="tabular-nums"><strong className="text-foreground">{percent(actual.margin)}</strong>{prior && <> · {percent(prior.margin)}</>}</span>
    </div>
  </>;
}

function DemandChart({ demand, brand, family, from, to, onFamily, onBrand }: { demand: ReturnType<typeof equipmentDemand>; brand: string; family: string; from: string; to: string; onFamily: (value: string) => void; onBrand: (value: string) => void }) {
  const rows = demandByAge(demand, family).filter(row => row.machines);
  const activeTypes = TIME_TYPES.filter(type => rows.some(row => row.hours[type] > 0));
  const max = Math.max(1, ...rows.map(row => row.total));
  const parkSize = rows.reduce((sum, row) => sum + row.machines, 0);
  const shortDate = (value: string) => value.slice(5).split("-").reverse().join("/");
  return <>
    <div className="mb-1 text-xs text-muted-foreground">Cierres del {shortDate(from)} al {shortDate(to)}</div>
    <div className="mb-2 flex flex-wrap items-end gap-2">
      <FilterSelect label="Marca" placeholder="Todas" width="w-[7.5rem]" value={brand}
        options={[{ value: "all", label: "Todas" }, ...demand.brands.map(value => ({ value, label: value }))]}
        onChange={onBrand} />
      <FilterSelect label="Familia" placeholder="Todas" width="w-[8.5rem]" value={family}
        options={[{ value: "all", label: "Todas" }, ...demand.rows.map(row => ({ value: row.name, label: row.name }))]} onChange={onFamily} />
    </div>
    {activeTypes.length ? <>
      <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {activeTypes.map(type => <LegendItem key={type} label={TIME_LABELS[type]} color={typeColors[TIME_TYPES.indexOf(type)]} />)}
      </div>
      <dl>
        {rows.map(row => <div key={row.age} className="grid min-h-8 grid-cols-[5rem_minmax(0,1fr)_4.5rem] items-center gap-2 border-t py-1 text-xs">
          <dt>{row.age}</dt>
          <dd className="flex h-2.5 overflow-hidden rounded bg-muted" aria-label={activeTypes.map(type => TIME_LABELS[type] + ": " + number.format(row.hours[type]) + " h").join(", ")}>
            {activeTypes.map(type => <span key={type} className={typeColors[TIME_TYPES.indexOf(type)]} style={{ width: `${row.hours[type] / max * 100}%` }} />)}
          </dd>
          <dd className="text-right font-semibold tabular-nums" title={`${integer.format(row.attended)} de ${integer.format(row.machines)} máquinas atendidas`}>{number.format(row.total)} h</dd>
        </div>)}
      </dl>
      <div className="mt-1 flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
        <span>Parque activo</span><span>{integer.format(parkSize)} máquinas</span>
      </div>
    </> : <div className="py-10 text-center text-sm text-muted-foreground">Sin horas registradas para la selección.</div>}
  </>;
}

export function BusinessReportTab({ userId, canBill, canCover, from, to, asOfYear }: {
  userId?: string; canBill: boolean; canCover: boolean; from: string; to: string; asOfYear: number;
}) {
  const [brand, setBrand] = useState("all");
  const [family, setFamily] = useState("all");
  const [source, setSource] = useState<"ledger" | "orders">();
  const year = Number(from.slice(0, 4));
  const ledger = useQuery({ queryKey: ["servicios-resultado-operativo", userId, to],
    queryFn: ({ signal }) => loadOperatingResult(`${year - 1}-01-01`, to, signal), enabled: Boolean(userId) && canBill, staleTime: 60_000 });
  const park = useQuery({ queryKey: ["servicios-parque-activo", userId], queryFn: ({ signal }) => loadActiveEquipment(signal),
    enabled: Boolean(userId) && canCover, staleTime: 60_000 });
  const orders = useOrdersReportQuery(userId, to, canCover);
  const comparison = operatingComparison(ledger.data ?? [], year);
  const demand = useMemo(() => park.data && orders.data ? equipmentDemand(park.data, orders.data, from, to, asOfYear, brand) : undefined,
    [park.data, orders.data, from, to, asOfYear, brand]);
  const visibleOrders = demand?.sourceOrders.filter(row => family === "all" || row.family === family);
  return <>
    {canBill && <OperatingCards comparison={comparison} />}
    <div className={cn("grid min-w-0 gap-3", canBill && canCover && "lg:grid-cols-2")}>
      {canBill && <BusinessPanel title="Ingresos y costos del mes" actions={comparison.current && <Button size="sm" variant="outline" onClick={() => setSource("ledger")}>Ver cuentas</Button>}>
        {ledger.data ? <OperatingChart comparison={comparison} /> :
          <SourceState message={ledger.isError ? "No se pudo consultar el mayor contable." : "Cargando mayor contable…"} retry={ledger.isError ? () => void ledger.refetch() : undefined} />}
      </BusinessPanel>}
      {canCover && <BusinessPanel title="Horas de servicio por antigüedad" actions={!!visibleOrders?.length && <Button size="sm" variant="outline" onClick={() => setSource("orders")}>Ver órdenes</Button>}>
        {demand ? <DemandChart demand={demand} brand={brand} family={family} from={from} to={to} onFamily={setFamily} onBrand={value => { setBrand(value); setFamily("all"); }} /> :
          <SourceState message={park.isError || orders.isError ? "No se pudo consultar el parque o las órdenes." : "Cargando parque y órdenes…"}
            retry={park.isError || orders.isError ? () => { void park.refetch(); void orders.refetch(); } : undefined} />}
      </BusinessPanel>}
    </div>
    {source === "ledger" && canBill && comparison.current && <LedgerSourceDrawer current={comparison.current} previous={comparison.previous} close={() => setSource(undefined)} />}
    {source === "orders" && canCover && visibleOrders && <OrdersSourceDrawer rows={visibleOrders} from={from} to={to} close={() => setSource(undefined)} />}
  </>;
}
