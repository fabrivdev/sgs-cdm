import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it } from "vitest";
import type { UnifiedCoverage } from "@/lib/unifiedCoverage";
import { OpportunitiesTab } from "./OpportunitiesTab";

afterEach(cleanup);

it("shows the historical transition and the opportunity bubbles without interactive chart controls", () => {
  const userId = "test-user";
  const current = { from: "2026-01-01", to: "2026-11-30" };
  const previous = { from: "2025-01-01", to: "2025-11-30" };
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["oportunidades-repuestos-servicio", userId, current.from, current.to], {
    ...current, owners: ["C1"], parts: [["C1", "2026-01-15", 100]], services: [], uncertainOwners: [],
  } satisfies Omit<UnifiedCoverage, "version" | "policy">);
  client.setQueryData(["oportunidades-repuestos-servicio", userId, previous.from, previous.to], {
    ...previous, owners: ["C1"], parts: [], services: [["C1", "2025-01-15", "DOLPHIN", "apertura_historica"]], uncertainOwners: [],
  } satisfies Omit<UnifiedCoverage, "version" | "policy">);
  client.setQueryData(["oportunidades-parque-chasis", userId], [{ id: "1", serie: "P43001", cliente_id: "C1" }]);
  render(<QueryClientProvider client={client}><OpportunitiesTab userId={userId} current={current} previous={previous} canSeeParts /></QueryClientProvider>);
  const first = screen.getByRole("heading", { name: "Transición de clientes" }).closest("section");
  const second = screen.getByRole("heading", { name: "Compra de repuestos sin servicio" }).closest("section");
  expect(within(first!).getByRole("cell", { name: /Solo servicio a Solo repuestos: 1 clientes/ })).toBeVisible();
  expect(within(second!).getByRole("cell", { name: "1 clientes, 1 máquinas, 1 meses con compra" })).toBeVisible();
  for (const panel of [first!, second!]) {
    expect(panel).toHaveClass("h-[25rem]");
    expect(within(panel).queryByRole("link")).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
  }
});
