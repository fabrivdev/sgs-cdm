import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { KpiItem, KpiStrip, Panel, SectionHeader } from "@/components/layout/AppPrimitives";
import { FilterSelect } from "@/components/filters/FiltersBar";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useOrdersReportQuery } from "./OrdersReportTab";
import { equipmentDemand, EQUIPMENT_AGES, ledgerCalendarComplete, ledgerTotal, loadActiveEquipment, loadOperatingResult, operatingBridge, type LedgerMonth } from "./businessModel";
import { TIME_LABELS, TIME_TYPES } from "./model";

const number = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 1 });
const usd = new Intl.NumberFormat("es-PY", { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", maximumFractionDigits: 0 });
const monthDate = new Intl.DateTimeFormat("es-PY", { timeZone: "UTC", month: "short", year: "numeric" });
const monthName = (month: string) => monthDate.format(new Date(month + "T00:00:00Z"));
const signed = (value: number) => (value > 0 ? "+" : "") + usd.format(value);
const percent = (value: number | null) => value == null ? "—" : number.format(value) + " %";
const periodLabel = (month: LedgerMonth) => monthName(month.mes) + (!ledgerCalendarComplete(month) ? " · parcial" : month.estado === "CERRADO" ? "" : " · cierre sin confirmar");

function SourceState({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="flex min-h-24 flex-wrap items-center justify-center gap-3 text-sm text-muted-foreground">
    <span>{message}</span>{retry && <Button size="sm" variant="outline" onClick={retry}>Reintentar</Button>}
  </div>;
}

function ResultChart({ base, current }: { base: LedgerMonth; current: LedgerMonth }) {
  const bridge = operatingBridge(base, current);
  const [selected, setSelected] = useState<string>();
  const detail = bridge.find(item => item.group === selected);
  const marks = [
    { group: null, name: monthName(base.mes), from: 0, to: ledgerTotal(base).result, delta: ledgerTotal(base).result },
    ...bridge,
    { group: null, name: monthName(current.mes), from: 0, to: ledgerTotal(current).result, delta: ledgerTotal(current).result },
  ];
  const values = marks.flatMap(item => [item.from, item.to]);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const pad = Math.max(1, (max - min) * 0.14);
  const position = (value: number) => (max + pad - value) / (max - min + 2 * pad) * 100;
  return <>
    <div className="overflow-x-auto pb-1" role="region" aria-label="Cascada del resultado operativo" tabIndex={0}>
      <div className="grid min-w-[760px] grid-cols-10">
        {marks.map((item, index) => {
          const top = Math.min(position(item.from), position(item.to));
          const bottom = Math.max(position(item.from), position(item.to));
          const sign = item.delta < 0 ? "bg-destructive" : item.delta > 0 ? "bg-emerald-600 dark:bg-emerald-500" : "bg-muted-foreground/55";
          return <div key={`${item.name}-${index}`} className="min-w-0 text-center">
            <div className="relative h-44" aria-hidden="true">
              <div className="absolute inset-x-0 border-t border-border" style={{ top: `${position(0)}%` }} />
              {index === 0 && <span className="absolute left-0 -translate-y-full text-[10px] text-muted-foreground" style={{ top: `${position(0)}%` }}>$0</span>}
              {index < marks.length - 1 && <div className="absolute left-1/2 -right-1/2 border-t border-dashed border-muted-foreground/50" style={{ top: `${position(item.to)}%` }} />}
              <div className={cn("absolute inset-x-[17%] min-h-px rounded-sm", item.group ? sign : "bg-primary")}
                style={{ top: `${top}%`, height: `${bottom - top}%` }} />
            </div>
            {item.group ? <button type="button" aria-pressed={detail?.group === item.group} onClick={() => setSelected(detail?.group === item.group ? undefined : item.group ?? undefined)}
              className="min-h-14 w-full rounded px-1 text-xs hover:bg-muted aria-pressed:bg-muted focus-visible:outline focus-visible:outline-primary">
              <span className={cn("block font-semibold tabular-nums", item.delta < 0 && "text-destructive", item.delta > 0 && "text-emerald-700 dark:text-emerald-400")}>{signed(item.delta)}</span>
              <span>{item.name}</span>
            </button> : <div className="px-1 pt-2 text-xs font-semibold"><div className="tabular-nums">{usd.format(item.delta)}</div>{item.name}</div>}
          </div>;
        })}
      </div>
    </div>
    {detail && <div className="max-h-56 overflow-auto rounded border" aria-label={detail.name}>
      <table className="w-full text-xs tabular-nums">
        <thead className="sticky top-0 bg-muted text-muted-foreground"><tr>
          <th scope="col" className="p-2 text-left">{detail.name} · Cuenta</th>
          <th scope="col" className="p-2 text-right">{monthName(base.mes)}</th>
          <th scope="col" className="p-2 text-right">{monthName(current.mes)}</th>
          <th scope="col" className="p-2 text-right">Variación</th>
        </tr></thead>
        <tbody>{detail.details.map(row => <tr key={row.code} className="border-t">
          <th scope="row" className="p-2 text-left font-normal">{row.code} · {row.description ?? "—"}</th>
          <td className="p-2 text-right">{usd.format(row.base / 100)}</td>
          <td className="p-2 text-right">{usd.format(row.current / 100)}</td>
          <td className="p-2 text-right">{signed(row.change)}</td>
        </tr>)}</tbody>
      </table>
      {!detail.details.length && <div className="p-2 text-xs text-muted-foreground">Sin movimientos en ambos meses.</div>}
    </div>}
  </>;
}

function OperatingResult({ data, year }: { data: LedgerMonth[]; year: number }) {
  const [currentMonth, setCurrentMonth] = useState("");
  const [baseMonth, setBaseMonth] = useState("");
  const selectedYear = data.filter(row => Number(row.mes.slice(0, 4)) === year);
  const current = selectedYear.find(row => row.mes === currentMonth) ?? selectedYear.filter(ledgerCalendarComplete).at(-1) ?? selectedYear.at(-1);
  if (!current) return <Panel><SectionHeader title="Resultado operativo" /><SourceState message="Sin movimientos de Servicios en el mayor para el período." /></Panel>;
  const benchmarks = data.filter(row => row.mes < current.mes && ledgerCalendarComplete(row));
  const base = benchmarks.find(row => row.mes === baseMonth) ?? benchmarks.at(-1);
  const totals = ledgerTotal(current);
  const tone = (value: number) => value < 0 ? "danger" as const : value > 0 ? "positive" as const : "default" as const;
  return <div className="space-y-3">
    <KpiStrip>
      <KpiItem label="Resultado operativo" value={usd.format(totals.result)} tone={tone(totals.result)} detail={periodLabel(current)} />
      <KpiItem label="Resultado con ingresos externos" value={usd.format(totals.externalAfterCosts)} tone={tone(totals.externalAfterCosts)} />
      <KpiItem label="Margen operativo" value={percent(totals.margin)} />
      <KpiItem label="Cobertura de costos con ingresos externos" value={percent(totals.costCoverage)} />
    </KpiStrip>
    <Panel>
      <SectionHeader title="Variación del resultado operativo" />
      <div className="mb-1 flex flex-wrap items-end gap-2">
        <FilterSelect label="Mes analizado" placeholder="Mes" width="w-[225px]" value={current.mes} options={selectedYear.map(row => ({ value: row.mes, label: periodLabel(row) }))} onChange={setCurrentMonth} />
        {base && ledgerCalendarComplete(current) && <FilterSelect label="Mes de comparación" placeholder="Mes" width="w-[225px]" value={base.mes} options={benchmarks.map(row => ({ value: row.mes, label: periodLabel(row) }))} onChange={setBaseMonth} />}
      </div>
      {base && ledgerCalendarComplete(current) ? <ResultChart key={current.mes + base.mes} base={base} current={current} /> :
        <SourceState message="El comparativo requiere dos meses con cobertura de calendario completa." />}
    </Panel>
  </div>;
}

const typeColors = ["bg-primary", "bg-sky-700 dark:bg-sky-600", "bg-amber-600", "bg-orange-800 dark:bg-orange-600", "bg-muted-foreground/60"];

function DemandChart({ demand, brand, onBrand }: { demand: ReturnType<typeof equipmentDemand>; brand: string; onBrand: (value: string) => void }) {
  const [selection, setSelection] = useState("");
  const cells = demand.rows.flatMap(row => row.cells);
  const key = (cell: typeof cells[number]) => `${cell.family}|${cell.age}`;
  const rate = (cell: typeof cells[number]) => cell.total / cell.machines * 100;
  const selected = cells.find(cell => key(cell) === selection) ?? cells.reduce<typeof cells[number] | undefined>((best, cell) => !best || cell.total > best.total ? cell : best, undefined);
  const max = Math.max(1, ...cells.map(rate));
  return <Panel>
    <SectionHeader title="Demanda de servicio por familia y antigüedad" actions={
      <FilterSelect label="Marca" placeholder="Todas" value={brand} options={[{ value: "all", label: "Todas" }, ...demand.brands.map(value => ({ value, label: value }))]} onChange={onBrand} />
    } />
    <div className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
      <span>Horas por 100 máquinas</span><span>Parque activo actual · {number.format(demand.machines)} con chasis conciliable</span>
      {demand.excluded > 0 && <span>{number.format(demand.excluded)} sin chasis único</span>}
    </div>
    {demand.closed && selected ? <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="max-h-[26rem] overflow-auto rounded border" role="region" aria-label="Matriz de demanda de servicio" tabIndex={0}>
        <table className="w-full min-w-[590px] text-xs tabular-nums">
          <thead className="sticky top-0 z-10 bg-muted text-muted-foreground"><tr>
            <th scope="col" className="p-2 text-left">Familia</th>
            {EQUIPMENT_AGES.map(age => <th key={age} scope="col" className="p-2 text-center">{age}</th>)}
          </tr></thead>
          <tbody>{demand.rows.map(row => <tr key={row.name} className="border-t">
            <th scope="row" className="p-2 text-left font-medium">{row.name}</th>
            {EQUIPMENT_AGES.map(age => {
              const cell = row.cells.find(item => item.age === age);
              return <td key={age} className="p-0.5 text-center">
                {cell ? <button type="button" aria-pressed={key(cell) === key(selected)}
                  aria-label={`${cell.family}, ${cell.age}, ${cell.attended && !cell.withHours ? "sin horas registradas" : number.format(rate(cell)) + " horas por 100 máquinas"}, base de ${cell.machines}`}
                  className="min-h-9 w-full rounded px-1 py-0.5 font-semibold aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-primary focus-visible:outline focus-visible:outline-primary"
                  style={{ backgroundColor: `hsl(var(--primary) / ${rate(cell) > 0 ? 0.10 + rate(cell) / max * 0.32 : 0.04})` }}
                  onClick={() => setSelection(key(cell))}>
                  {cell.attended && !cell.withHours ? "Sin horas" : number.format(rate(cell))}<span className="block text-[10px] font-normal text-muted-foreground">{number.format(cell.machines)} maq.</span>
                </button> : <span className="text-muted-foreground">—</span>}
              </td>;
            })}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="self-start rounded border p-3" aria-live="polite">
        <h3 className="text-sm font-semibold">{selected.family} · {selected.age}</h3>
        <div className="my-3 grid grid-cols-2 gap-3 text-xs text-muted-foreground">
          <div><strong className="block text-lg text-foreground">{number.format(selected.attended)} / {number.format(selected.machines)}</strong>Máquinas atendidas</div>
          <div><strong className="block text-lg text-foreground">{selected.withHours ? number.format(selected.total / selected.withHours) : "—"}</strong>Horas por máquina con registro</div>
        </div>
        <div className="my-3 flex h-2.5 overflow-hidden rounded bg-muted" aria-hidden="true">
          {selected.total > 0 && TIME_TYPES.map((type, index) => <span key={type} className={typeColors[index]} style={{ width: `${selected.hours[type] / selected.total * 100}%` }} />)}
        </div>
        <dl className="grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-1 text-xs tabular-nums">
          {TIME_TYPES.map((type, index) => <div key={type} className="contents">
            <dt className="flex items-center gap-1.5"><span className={cn("h-2 w-2 rounded-sm", typeColors[index])} />{TIME_LABELS[type]}</dt>
            <dd className="text-right">{selected.withHours ? number.format(selected.hours[type]) + " h" : "—"}</dd>
            <dd className="text-right text-muted-foreground">{percent(selected.total ? selected.hours[type] / selected.total * 100 : null)}</dd>
          </div>)}
        </dl>
      </div>
    </div> : <SourceState message={!demand.closed ? "Sin órdenes cerradas de servicio en el período." : "Sin máquinas con chasis conciliable para la selección."} />}
  </Panel>;
}

export function BusinessReportTab({ userId, canBill, canCover, from, to, asOfYear }: {
  userId?: string; canBill: boolean; canCover: boolean; from: string; to: string; asOfYear: number;
}) {
  const [brand, setBrand] = useState("all");
  const year = Number(from.slice(0, 4));
  const ledger = useQuery({ queryKey: ["servicios-resultado-operativo", userId, to],
    queryFn: ({ signal }) => loadOperatingResult(`${year - 1}-01-01`, to, signal), enabled: Boolean(userId) && canBill, staleTime: 60_000 });
  const park = useQuery({ queryKey: ["servicios-parque-activo", userId], queryFn: ({ signal }) => loadActiveEquipment(signal),
    enabled: Boolean(userId) && canCover, staleTime: 60_000 });
  const orders = useOrdersReportQuery(userId, to, canCover);
  return <>
    {canBill && (ledger.data ? <OperatingResult data={ledger.data} year={year} /> : <Panel>
      <SectionHeader title="Resultado operativo" />
      <SourceState message={ledger.isError ? "No se pudo consultar el mayor contable." : "Cargando mayor contable…"} retry={ledger.isError ? () => void ledger.refetch() : undefined} />
    </Panel>)}
    {canCover && (park.data && orders.data ? <DemandChart demand={equipmentDemand(park.data, orders.data, from, to, asOfYear, brand)} brand={brand} onBrand={setBrand} /> : <Panel>
      <SectionHeader title="Demanda de servicio por familia y antigüedad" />
      <SourceState message={park.isError || orders.isError ? "No se pudo consultar el parque o las órdenes." : "Cargando parque y órdenes…"}
        retry={park.isError || orders.isError ? () => { void park.refetch(); void orders.refetch(); } : undefined} />
    </Panel>)}
  </>;
}
