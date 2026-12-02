import { useState } from "react";
import { ResponsiveDrawer, ResponsiveDrawerBody, ResponsiveDrawerHeader } from "@/components/ui/responsive-drawer";
import { Input } from "@/components/ui/input";
import { LEDGER_LINES, ledgerAccounts, ledgerTotal, type equipmentDemand, type LedgerLine, type LedgerMonth } from "./businessModel";
import { TIME_LABELS, TIME_TYPES } from "./model";

const amount = new Intl.NumberFormat("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hours = new Intl.NumberFormat("es-PY", { maximumFractionDigits: 2 });
const money = (value: number) => (value < 0 ? "−" : "") + "$" + amount.format(Math.abs(value));
const date = (value: string) => value.split("-").reverse().join("/");

export function LedgerSourceDrawer({ current, previous, close }: { current: LedgerMonth; previous?: LedgerMonth; close: () => void }) {
  const totals = ledgerTotal(current);
  const prior = previous ? ledgerTotal(previous) : undefined;
  return <ResponsiveDrawer open onOpenChange={open => { if (!open) close(); }} title="Cuentas del resultado operativo">
    <ResponsiveDrawerHeader>
      <h2 className="text-base font-semibold">Cuentas del resultado operativo</h2>
      <div className="text-xs text-muted-foreground">Mayor TOTVS · Centro 101002 · USD · {date(current.desde)}–{date(current.hasta)}</div>
      {previous && <div className="text-xs text-muted-foreground">Comparación · {date(previous.desde)}–{date(previous.hasta)}</div>}
    </ResponsiveDrawerHeader>
    <ResponsiveDrawerBody className="space-y-3">
      <p className="text-sm">El resultado suma los ingresos externos, los cargos internos y los ajustes de ingresos, y resta los costos y gastos del sector.</p>
      <div className="space-y-2">
        {(Object.keys(LEDGER_LINES) as LedgerLine[]).map(line => {
          const accounts = new Map<string, { code: string; label: string | null; group: string; actual?: number; prior?: number }>();
          for (const [key, period] of [["actual", current], ["prior", previous]] as const) {
            if (!period) continue;
            for (const row of ledgerAccounts(period, line)) {
              const id = row.grupo + ":" + row.cuenta;
              const account = accounts.get(id) ?? { code: row.cuenta, label: row.descripcion, group: row.grupo };
              account[key] = line === "costs" ? -row.impacto : row.impacto;
              accounts.set(id, account);
            }
          }
          return <details key={line} className="rounded border" open={line === "external" || undefined}>
            <summary className="cursor-pointer p-2.5 text-sm font-medium"><span>{LEDGER_LINES[line].label}</span>
              <span className="float-right tabular-nums">{money(totals[line])}</span>
            </summary>
            {line === "internal" && <p className="px-2.5 pb-2 text-xs text-muted-foreground">Movimientos de ventas locales que identifican a Campos del Mañana en el historial del asiento.</p>}
            {accounts.size ? <table className="w-full table-fixed text-xs tabular-nums">
              <thead className="border-t bg-muted text-muted-foreground"><tr><th scope="col" className="p-2 text-left">Cuenta</th>
                <th scope="col" className="w-24 p-2 text-right">Mes mostrado</th>{previous && <th scope="col" className="w-24 p-2 text-right">Mes anterior</th>}</tr></thead>
              <tbody>{[...accounts].map(([key, row]) => <tr key={key} className="border-t">
                <th scope="row" className="break-words p-2 text-left font-normal">{row.code} · {row.label || "Sin descripción"}
                  {row.group === "mo_km" && <span className="block text-muted-foreground">MO y KM identificados</span>}
                  {row.group === "externo_otro" && <span className="block text-muted-foreground">Resto de ventas en estas cuentas</span>}
                </th>
                <td className="p-2 text-right">{money(row.actual ?? 0)}</td>
                {previous && <td className="p-2 text-right">{money(row.prior ?? 0)}</td>}
              </tr>)}</tbody>
              <tfoot className="border-t font-semibold"><tr><th scope="row" className="p-2 text-left">Subtotal</th>
                <td className="p-2 text-right">{money(totals[line])}</td>{prior && <td className="p-2 text-right">{money(prior[line])}</td>}</tr></tfoot>
            </table> : <div className="border-t p-2 text-xs text-muted-foreground">Sin movimientos en estas cuentas.</div>}
          </details>;
        })}
      </div>
      <div className="flex justify-between gap-3 rounded border bg-muted p-3 text-sm font-semibold"><span>Resultado operativo</span>
        <span className="text-right">{money(totals.result)}{prior && <span className="block text-xs font-normal text-muted-foreground">Anterior {money(prior.result)}</span>}</span>
      </div>
    </ResponsiveDrawerBody>
  </ResponsiveDrawer>;
}

type SourceOrder = ReturnType<typeof equipmentDemand>["sourceOrders"][number];
export function OrdersSourceDrawer({ rows, from, to, close }: { rows: SourceOrder[]; from: string; to: string; close: () => void }) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const visible = rows.filter(row => [row.order.id, row.order.chassis, row.family, row.age].some(value => value.toLowerCase().includes(term)));
  const orderRows = [...visible].sort((a, b) => (b.order.closed ?? "").localeCompare(a.order.closed ?? "") || a.order.id.localeCompare(b.order.id));
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return <ResponsiveDrawer open onOpenChange={open => { if (!open) close(); }} title="Órdenes incluidas" size="xl">
    <ResponsiveDrawerHeader>
      <h2 className="text-base font-semibold">Órdenes incluidas</h2>
      <div className="text-xs text-muted-foreground">OS cerradas · {date(from)}–{date(to)} · {hours.format(rows.length)} OS · {hours.format(total)} h</div>
    </ResponsiveDrawerHeader>
    <ResponsiveDrawerBody className="space-y-3">
      <p className="text-sm">Las horas se toman de las OS cerradas y el tramo de antigüedad, del año de fabricación del mismo chasis en el parque activo.</p>
      <Input value={search} type="search" aria-label="Buscar OS o chasis" placeholder="Buscar OS, chasis o familia" onChange={event => setSearch(event.target.value)} />
      {orderRows.length ? <table className="w-full table-fixed text-xs tabular-nums">
        <thead className="bg-muted text-muted-foreground"><tr><th scope="col" className="p-2 text-left">OS / Chasis</th>
          <th scope="col" className="p-2 text-left">Cierre / Equipo</th><th scope="col" className="p-2 text-right">Horas</th></tr></thead>
        <tbody>{orderRows.map(({ order, family, age, hours: recorded, total: rowTotal }) => <tr key={order.id} className="border-b align-top">
          <th scope="row" className="break-words p-2 text-left font-medium">{order.id}<span className="block font-normal text-muted-foreground">{order.chassis}</span></th>
          <td className="p-2">{order.closed ? date(order.closed) : "—"}<span className="block text-muted-foreground">{family} · {age}</span></td>
          <td className="p-2 text-right"><strong>{hours.format(rowTotal)} h</strong>
            {TIME_TYPES.filter(type => recorded[type] > 0).map(type => <span key={type} className="block text-muted-foreground">{TIME_LABELS[type]} · {hours.format(recorded[type])} h</span>)}
          </td>
        </tr>)}</tbody>
      </table> : <p className="py-4 text-center text-sm text-muted-foreground">Sin órdenes con ese filtro.</p>}
    </ResponsiveDrawerBody>
  </ResponsiveDrawer>;
}
