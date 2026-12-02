import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LedgerSourceDrawer, OrdersSourceDrawer } from "./BusinessReportSources";
import type { LedgerMonth } from "./businessModel";
import type { PreparedOrder } from "./ordersReport";

afterEach(cleanup);

it("lists both months, the accounts behind the subtotal, and the reconciled result", () => {
  const month: LedgerMonth = { mes: "2026-07-01", desde: "2026-07-01", hasta: "2026-07-31", estado: "CERRADO", cuentas: [
    { cuenta: "41111002", descripcion: "Ventas mercado local", grupo: "mo_km", impacto: 100 },
    { cuenta: "51311001", descripcion: "Nómina", grupo: "nomina", impacto: -150 },
  ] };
  const previous: LedgerMonth = { ...month, mes: "2026-06-01", desde: "2026-06-01", hasta: "2026-06-30", cuentas: [
    { ...month.cuentas[0], impacto: 80 },
  ] };
  render(<LedgerSourceDrawer current={month} previous={previous} close={vi.fn()} />);
  const dialog = screen.getByRole("dialog", { name: "Cuentas del resultado operativo" });
  expect(within(dialog).getByText(/30\/06\/2026/)).toBeVisible();
  expect(within(dialog).getByText(/41111002 · Ventas mercado local/)).toBeVisible();
  expect(within(dialog).getByText("−$50,00")).toBeVisible();
});

it("finds a source OS by chassis and retains the total for the chart selection", () => {
  const hours: PreparedOrder["hours"] = { Cliente: 4, Garantia: 6, Interno: 0, "Agrega al costo": 0, "Sin tipo": 0 };
  const order: PreparedOrder = { id: "01-0001", chassis: "A51300", opened: "2026-07-01", closed: "2026-07-03", status: "Cerrada",
    brand: "CLAAS", branch: "Santa Rita", family: "AXION", customer: "", customerName: null, eligibleService: true, hours, totalHours: 10 };
  const row = { order, family: "AXION", age: "0–2 años", hours, total: 10 } as const;
  render(<OrdersSourceDrawer rows={[row, { ...row, order: { ...order, id: "01-0002", chassis: "A51400" } }]}
    from="2026-07-01" to="2026-07-31" close={vi.fn()} />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "A51300" } });
  expect(screen.getByText("01-0001")).toBeVisible();
  expect(screen.queryByText("01-0002")).not.toBeInTheDocument();
  expect(screen.getByText(/2 OS · 20 h/)).toBeVisible();
});
