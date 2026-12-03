import { useMemo } from "react";
import { Panel } from "@/components/layout/AppPrimitives";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { operatingStatement, type LedgerMonth } from "./operatingResult";

const months = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const money = new Intl.NumberFormat("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percentage = new Intl.NumberFormat("es-PY", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const monthName = (date: string) => months[Number(date.slice(5, 7)) - 1];
const dateLabel = (date: string) => date.split("-").reverse().join("/");

function monthHeading(month: LedgerMonth) {
  const end = new Date(Date.UTC(Number(month.mes.slice(0, 4)), Number(month.mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
  if (month.desde !== month.mes) return `${monthName(month.mes)} · ${Number(month.desde.slice(-2))}–${Number(month.hasta.slice(-2))}`;
  return month.hasta === end ? monthName(month.mes) : `${monthName(month.mes)} · al ${Number(month.hasta.slice(-2))}`;
}

function formatMetric(value: number | null, isMargin: boolean) {
  if (value == null || (!isMargin && value === 0)) return "—";
  const sign = value < 0 ? "−" : "";
  return isMargin ? sign + percentage.format(Math.abs(value)) + " %" : sign + "$ " + money.format(Math.abs(value));
}

export function OperatingResultTab({ data, error, retry }: {
  data?: LedgerMonth[]; error: boolean; retry: () => void;
}) {
  const statement = useMemo(() => operatingStatement(data ?? []), [data]);
  if (!statement.months.length) return <Panel className="space-y-2 py-8 text-center text-sm">
    {error ? <><p role="alert">No se pudo consultar el resultado del Libro Mayor.</p>
      <Button variant="outline" size="sm" onClick={retry}>Reintentar</Button></>
      : data ? <p className="text-muted-foreground">Sin movimientos de Servicios en el Libro Mayor para este período.</p>
        : <p role="status" className="text-muted-foreground">Cargando resultado…</p>}
  </Panel>;

  const first = statement.months[0];
  const last = statement.months.at(-1)!;
  const accumulated = first.mes === last.mes ? "Acumulado" : monthName(first.mes).slice(0, 3) + "–" + monthName(last.mes).slice(0, 3);
  return <Panel>
    <Table aria-label="Resultado operativo de Servicios">
      <TableHeader className="bg-muted">
        <TableRow className="h-9">
          <TableHead scope="col">Cuenta agrupada</TableHead>
          {statement.months.map(month => <TableHead key={month.mes} scope="col" className="whitespace-nowrap text-right"
            title={dateLabel(month.desde) + " – " + dateLabel(month.hasta)}>{monthHeading(month)}</TableHead>)}
          <TableHead scope="col" className="whitespace-nowrap bg-primary/10 text-right"
            title={dateLabel(first.desde) + " – " + dateLabel(last.hasta)}>{accumulated}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {statement.rows.map(row => <TableRow key={row.key} className={cn("h-8",
          row.kind === "section" && "bg-muted/70 font-semibold",
          (row.kind === "result" || row.kind === "margin") && "bg-muted/40 font-semibold")}>
          <th scope="row" className={cn("min-w-72 py-1.5 pr-3 text-left",
            row.kind === "detail" ? "pl-7 font-normal" : "pl-3")}>{row.label}</th>
          {[...row.values, row.total].map((value, index) => <TableCell key={index} className={cn(
            "whitespace-nowrap py-1.5 text-right tabular-nums",
            index === row.values.length && "bg-primary/5 font-semibold",
            (row.kind === "result" || row.kind === "margin") && value != null && value < 0 && "text-destructive",
          )}>{formatMetric(value, row.kind === "margin")}</TableCell>)}
        </TableRow>)}
      </TableBody>
    </Table>
  </Panel>;
}
