import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it } from "vitest";
import type { UnifiedCoverage } from "@/lib/unifiedCoverage";
import { CustomersTab } from "./CustomersTab";

afterEach(cleanup);

it("renders cross-sell in both directions and filters the customer follow-up list", () => {
  const userId = "test-user";
  const current = { from: "2026-01-01", to: "2026-11-30" };
  const previous = { from: "2025-01-01", to: "2025-11-30" };
  const client = new QueryClient();
  client.setQueryData(["oportunidades-repuestos-servicio", userId, current.from, current.to], {
    ...current, version: 1, policy: "all_park_closed_or_completed_v2", owners: ["A", "B", "C", "D", "E"],
    parts: [["A", "2026-01-15", 100], ["C", "2026-01-01", 50], ["D", "2026-09-03", 50]],
    services: [["B", "2026-02-15", "OS-1", "cierre"], ["C", "2026-01-20", "OS-2", "cierre"]], uncertainOwners: ["E"],
  } satisfies UnifiedCoverage);
  client.setQueryData(["oportunidades-repuestos-servicio", userId, previous.from, previous.to], {
    ...previous, version: 1, policy: "all_park_closed_or_completed_v2", owners: ["A", "B", "C"],
    parts: [["A", "2025-01-30", 100]], services: [], uncertainOwners: [],
  } satisfies UnifiedCoverage);
  client.setQueryData(["oportunidades-parque-chasis", userId], ["A", "B", "C", "D", "E"].map((id, n) => ({
    id, serie: "A4300" + n, cliente_id: id, clientes: { sucursal: "Santa Rita", nombre: "Cliente " + id },
  })));
  render(<QueryClientProvider client={client}><CustomersTab userId={userId} current={current} previous={previous} /></QueryClientProvider>);
  expect(screen.getByText("Servicio → Repuestos")).toBeVisible();
  expect(screen.getByText("Repuestos → Servicio")).toBeVisible();
  expect(screen.queryByRole("region", { name: "Indicadores" })).toBeNull();
  const table = screen.getByRole("table");
  const customerA = within(table).getByText("Cliente A").closest("tr")!;
  expect(within(customerA).getByText("Prioridad alta")).toHaveClass("text-destructive");
  expect(within(customerA).getAllByRole("cell").map(cell => cell.textContent)).toEqual([
    "Cliente A", "Prioridad alta", "Ofrecer servicio", "319", "Santa Rita", "1", "1", "15/01/2026", "0", "—",
  ]);
  expect(within(table).getByText("Cliente B")).toBeVisible();
  const customerC = within(table).getByText("Cliente C").closest("tr")!;
  expect(within(customerC).getByText("Ambos rubros")).toHaveClass("text-emerald-700");
  expect(within(customerC).getByTitle("Cruce en 19 días")).toHaveTextContent("19");
  expect(within(table).getByText("Pendiente", { exact: true })).toHaveClass("text-amber-700");
  expect(within(table).getByText("Sin verificar", { exact: true })).toHaveClass("text-muted-foreground");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "cliente b" } });
  expect(within(table).queryByText("Cliente A")).toBeNull();
  expect(within(table).getByText("Cliente B")).toBeVisible();
});
