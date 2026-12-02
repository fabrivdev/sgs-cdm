import { CartesianGrid, Line, LineChart, ResponsiveContainer, XAxis, YAxis } from "recharts";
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
      <th scope="col" className="w-[31%] p-1.5 text-left font-medium">Parque activo</th>
      {PURCHASE_FREQUENCY.map((label, index) => <th key={label} scope="col" className={cn("p-1.5 text-center font-medium", frequencyColors[index])}>{label}</th>)}
      <th scope="col" className="p-1.5 font-semibold">Total</th>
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
  const series = trend.map(row => ({ name: MONTHS[Number(row.month.slice(5, 7)) - 1], clients: row.clients }));
  return <div className="h-full min-h-0" role="img" aria-label={series.map(row => `${row.name}: ${row.clients} clientes`).join(", ")}>
    <div className="mb-2 text-xs text-muted-foreground"><strong className="mr-1 text-base text-foreground">{number.format(latest?.clients ?? 0)}</strong>clientes al corte</div>
    <div className="h-[12.5rem] min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={series} margin={{ top: 6, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="name" tickLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} minTickGap={12} />
          <YAxis domain={[0, "auto"]} allowDecimals={false} width={36} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
          <Line type="linear" dataKey="clients" stroke={primary} strokeWidth={2.5} dot={{ r: 2.5, fill: primary }} activeDot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  </div>;
}

export function BranchOpportunities({ branches }: { branches: Profile["branches"] }) {
  return <dl aria-label="Clientes compradores de repuestos sin servicio por sucursal">
    {branches.map(branch => {
      const share = branch.open / branch.buyers;
      return <div key={branch.label} className="grid min-h-8 grid-cols-[5.5rem_minmax(0,1fr)_6.5rem] items-center gap-2 border-b py-1.5 text-xs sm:grid-cols-[7rem_minmax(0,1fr)_8rem] sm:gap-3">
        <dt className="font-medium">{branch.label}</dt>
        <dd className="h-2 rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} /></dd>
        <dd className="text-right tabular-nums"><strong>{number.format(branch.open)} de {number.format(branch.buyers)}</strong><span className="text-muted-foreground"> · {percent.format(share)}</span></dd>
      </div>;
    })}
  </dl>;
}
