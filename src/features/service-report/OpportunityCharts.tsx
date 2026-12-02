import { Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import { MONTHS } from "./model";
import { PURCHASE_FREQUENCY, type customerTransitions, type partsOpportunityFrequency } from "./opportunities";

const number = new Intl.NumberFormat("es-PY");
const percent = new Intl.NumberFormat("es-PY", { style: "percent", maximumFractionDigits: 1 });
const primary = "hsl(var(--primary))";
type Profile = ReturnType<typeof partsOpportunityFrequency>;

export function ServiceContinuity({ report, priorYear, currentYear }: {
  report: ReturnType<typeof customerTransitions>; priorYear: string; currentYear: string;
}) {
  const flows = [
    { origin: "Con servicio", outcomes: [{ label: "Volvieron al servicio", count: report.stayed, color: primary }, { label: "Sin servicio este año", count: report.lost, color: "hsl(39 86% 53%)" }] },
    { origin: "Sin servicio al corte", outcomes: [
      ...(report.gains ? [
        { label: "Primer servicio registrado", count: report.gains.first, color: primary },
        { label: "Recuperados de años anteriores", count: report.gains.recovered, color: "hsl(199 48% 44%)" },
        ...(report.gains.latePrevious ? [{ label: `Atendidos tras el corte de ${priorYear}`, count: report.gains.latePrevious, color: primary }] : []),
      ] : [{ label: "Atendidos este año", count: report.gained, color: primary }]),
      { label: "Siguen sin servicio", count: report.neither, color: "hsl(var(--muted-foreground) / 0.65)" },
    ] },
  ];
  const scale = Math.max(1, ...flows.flatMap(flow => flow.outcomes.map(outcome => outcome.count)));
  return <div className="grid grid-cols-[minmax(5rem,1fr)_minmax(1.5rem,1fr)_minmax(8.5rem,1.65fr)] gap-x-1.5 sm:gap-x-3">
    <div className="pb-2 text-xs font-medium text-muted-foreground">{priorYear}</div>
    <div aria-hidden="true" />
    <div className="pb-2 text-xs font-medium text-muted-foreground">{currentYear}</div>
    {flows.map(({ origin, outcomes }) => {
      const base = outcomes.reduce((total, outcome) => total + outcome.count, 0);
      const height = outcomes.length * 43;
      return <div key={origin} className="contents">
        <div className="my-3 self-center rounded-md border bg-muted/30 px-2 py-2 text-xs sm:px-3">
          <strong className="block">{origin}</strong>
          <span className="text-muted-foreground">{number.format(base)} clientes</span>
        </div>
        <svg className="w-full self-center" style={{ height }} viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden="true">
          {outcomes.map((outcome, index) => {
            const start = height / 2 + (index - (outcomes.length - 1) / 2) * 12;
            const end = (index + 0.5) * 43;
            return <path key={outcome.label} d={`M 0 ${start} C 46 ${start} 54 ${end} 100 ${end}`}
              fill="none" stroke={outcome.color} strokeOpacity={0.48} strokeWidth={outcome.count ? Math.max(2, 18 * outcome.count / scale) : 0} />;
          })}
        </svg>
        <dl className="grid auto-rows-fr gap-y-1 py-0.5 text-xs" style={{ minHeight: height }}>
          {outcomes.map(outcome => <div key={outcome.label} className="flex min-w-0 flex-col justify-center rounded border-l-[3px] bg-muted/35 px-2" style={{ borderColor: outcome.color }}>
            <dt className="font-medium leading-tight">{outcome.label}</dt>
            <dd className="font-semibold tabular-nums">{number.format(outcome.count)} <span className="font-normal text-muted-foreground">{base ? `· ${percent.format(outcome.count / base)}` : ""}</span></dd>
          </div>)}
        </dl>
      </div>;
    })}
  </div>;
}

const frequencyColors = ["bg-slate-400/10", "bg-sky-600/10", "bg-primary/15"];

export function PurchaseFrequency({ bands }: { bands: Profile["bands"] }) {
  const totals = PURCHASE_FREQUENCY.map((_, index) => bands.reduce((sum, band) => sum + band.counts[index], 0));
  return <table className="w-full table-fixed border-separate border-spacing-0 text-right text-xs tabular-nums" aria-label="Clientes por meses de compra de repuestos y parque activo">
    <thead className="text-[11px] text-muted-foreground sm:text-xs"><tr>
      <th scope="col" rowSpan={2} className="w-[31%] p-1.5 text-left font-medium">Tamaño del parque</th>
      <th colSpan={3} className="p-1.5 text-center font-semibold">Meses distintos en los que compraron repuestos</th>
      <th scope="col" rowSpan={2} className="w-[17%] p-1.5 font-semibold">Total clientes</th>
    </tr><tr>
      {PURCHASE_FREQUENCY.map((label, index) => <th key={label} scope="col" className={cn("p-1.5 text-center font-medium", frequencyColors[index])}>{label}</th>)}
    </tr></thead>
    <tbody>{bands.map(band => <tr key={band.label}>
      <th scope="row" className="h-10 border-t px-1.5 text-left font-medium">{band.label}</th>
      {band.counts.map((count, index) => <td key={PURCHASE_FREQUENCY[index]} className={cn("border-t p-1.5 text-center", count > 0 && frequencyColors[index])}>{number.format(count)}</td>)}
      <td className="border-t p-1.5 font-semibold">{number.format(band.total)}</td>
    </tr>)}</tbody>
    <tfoot><tr className="bg-muted/45 font-semibold"><th scope="row" className="border-t p-1.5 text-left">Total clientes</th>
      {totals.map((count, index) => <td key={PURCHASE_FREQUENCY[index]} className="border-t p-1.5 text-center">{number.format(count)}</td>)}
      <td className="border-t p-1.5">{number.format(totals.reduce((sum, count) => sum + count, 0))}</td>
    </tr></tfoot>
  </table>;
}

export function OpportunityTrend({ trend }: { trend: Profile["trend"] }) {
  const latest = trend.at(-1);
  const series = trend.map((row, index) => ({ ...row, name: MONTHS[Number(row.month.slice(5, 7)) - 1],
    previousClients: trend[index - 1]?.clients,
  }));
  const buyersColor = "hsl(200 25% 60%)";
  const balanceColor = "hsl(var(--muted-foreground))";
  const increaseColor = "hsl(146 65% 34%)";
  const decreaseColor = "hsl(var(--destructive))";
  const tick = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };
  return <div className="min-w-0">
    <p className="mb-2 flex flex-wrap items-baseline gap-x-1 text-xs text-muted-foreground">
      <strong className="text-base text-foreground">{number.format(latest?.clients ?? 0)}</strong>
      <span>sin servicio al corte</span>
      <span>· Total de compradores {number.format(latest?.buyers ?? 0)}</span>
      {!!latest?.buyers && <span>· {percent.format(latest.clients / latest.buyers)}</span>}
    </p>
    <div className="h-[12rem] min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={series} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="name" tickLine={false} tick={tick} minTickGap={5} />
          <YAxis domain={[0, "auto"]} allowDecimals={false} width={34} tickLine={false} axisLine={false} tick={tick} />
          <Tooltip cursor={{ fill: "hsl(var(--muted) / 0.35)" }} content={({ active, label }) => {
            const index = active ? series.findIndex(item => item.name === label) : -1;
            const row = series[index];
            if (!row) return null;
            const previous = series[index - 1];
            return <div className="rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-sm">
              <p className="mb-1 font-semibold">{row.name} · {previous ? "acumulado al corte" : "primer corte del año"}</p>
              <p>{number.format(row.buyers)} compradores de repuestos</p>
              <p>{number.format(row.buyers - row.clients)} con servicio registrado</p>
              <p>{number.format(row.clients)} sin servicio registrado</p>
              {previous && <>
                <p className="mt-2 border-t pt-1 font-medium">Cambios frente al corte de {previous.name}</p>
                {row.clients !== previous.clients && <p className="font-medium">
                  {row.clients > previous.clients ? "+" : "−"}{number.format(Math.abs(row.clients - previous.clients))} en el saldo sin servicio
                </p>}
                {row.entered > 0 && <p>+{number.format(row.entered)} se sumaron al grupo sin servicio</p>}
                {row.served > 0 && <p>−{number.format(row.served)} recibieron servicio</p>}
                {row.adjusted > 0 && <p>−{number.format(row.adjusted)} por ajustes de compras</p>}
                {!row.entered && !row.served && !row.adjusted && <p>Sin entradas ni salidas</p>}
              </>}
            </div>;
          }} />
          <Bar dataKey="buyers" name="Compradores de repuestos" fill={buyersColor} fillOpacity={0.45} maxBarSize={32} isAnimationActive={false} />
          <Line dataKey="clients" name="Compradores sin servicio" type="linear" stroke={balanceColor} strokeWidth={1.5}
            dot={{ r: 2, fill: balanceColor }} isAnimationActive={false} />
          {series.map(({ name, clients, previousClients }) => {
            if (previousClients === undefined || clients === previousClients) return null;
            const fill = clients > previousClients ? increaseColor : decreaseColor;
            return <ReferenceArea key={name} isFront x1={name} x2={name} y1={previousClients} y2={clients}
              shape={({ x, y, width, height }: { x?: number; y?: number; width?: number; height?: number }) => {
                if (x === undefined || y === undefined || width === undefined || height === undefined) return <g />;
                const markWidth = Math.min(12, width * 0.6);
                const markHeight = Math.max(3, height);
                return <rect x={x + (width - markWidth) / 2} y={y - (markHeight - height) / 2}
                  width={markWidth} height={markHeight} rx={1} fill={fill} pointerEvents="none"
                  aria-hidden="true" className="opportunity-month-change" />;
              }} />;
          })}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2 w-2 rounded-sm opacity-60" style={{ background: buyersColor }} />Compradores de repuestos</li>
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-3 rounded-full bg-muted-foreground" />Compradores sin servicio</li>
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-1.5 rounded-sm" style={{ background: increaseColor }} />Más sin servicio</li>
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-1.5 rounded-sm" style={{ background: decreaseColor }} />Menos sin servicio</li>
    </ul>
  </div>;
}

export function BranchOpportunities({ branches }: { branches: Profile["branches"] }) {
  const total = { label: "Total", parkClients: 0, buyers: 0, open: 0 };
  for (const branch of branches) {
    total.parkClients += branch.parkClients;
    total.buyers += branch.buyers;
    total.open += branch.open;
  }
  const row = (branch: typeof total) => {
    const share = branch.buyers ? branch.open / branch.buyers : null;
    return <tr key={branch.label} className="border-t">
      <th scope="row" className="px-1 py-2 text-left font-medium">{branch.label}</th>
      <td className="px-1 py-2">{number.format(branch.parkClients)}</td>
      <td className="px-1 py-2">{number.format(branch.buyers)}</td>
      <td className="px-1 py-2">{number.format(branch.open)}</td>
      <td className="px-1 py-2">
        <div className="flex items-center justify-end gap-2">
          <span className="hidden h-1.5 max-w-20 flex-1 rounded-full bg-muted sm:block" aria-hidden="true">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${(share ?? 0) * 100}%` }} />
          </span>
          <span className="min-w-9">{share === null ? "—" : percent.format(share)}</span>
        </div>
      </td>
    </tr>;
  };
  return <table className="w-full table-fixed text-right text-xs tabular-nums" aria-label="Clientes del parque activo por sucursal">
    <thead className="text-[11px] text-muted-foreground sm:text-xs"><tr>
      <th scope="col" className="w-1/4 px-1 pb-2 text-left font-medium">Sucursal</th>
      <th scope="col" className="w-[16%] px-1 pb-2 font-medium">Con máquinas</th>
      <th scope="col" className="w-[21%] px-1 pb-2 font-medium">Compraron repuestos</th>
      <th scope="col" className="w-[15%] px-1 pb-2 font-medium">Sin servicio</th>
      <th scope="col" className="px-1 pb-2 font-medium">% sin servicio</th>
    </tr></thead>
    <tbody>{branches.map(row)}</tbody>
    <tfoot className="bg-muted/45 font-semibold">{row(total)}</tfoot>
  </table>;
}
