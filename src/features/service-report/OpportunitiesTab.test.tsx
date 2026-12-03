import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import type { UnifiedCoverage } from "@/lib/unifiedCoverage";
import { OpportunitiesTab } from "./OpportunitiesTab";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the cohort outcome and coverage by equipment without interactive chart controls", () => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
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
  client.setQueryData(["oportunidades-historial-servicio", userId, current.from], new Map([["C1", "2025-01-15"]]));
  client.setQueryData(["oportunidades-chasis-atendidos", userId, current.from, current.to, []], new Set());
  client.setQueryData(["oportunidades-parque-chasis", userId], [{ id: "1", serie: "P43001", subgrupo: "TRACTORES", cliente_id: "C1", clientes: { sucursal: "Santa Rita" } }]);
  render(<QueryClientProvider client={client}><OpportunitiesTab userId={userId} current={current} previous={previous} canSeeParts /></QueryClientProvider>);
  const first = screen.getByRole("heading", { name: "Continuidad del servicio" }).closest("section");
  const second = screen.getByRole("heading", { name: "Máquinas atendidas por tipo" }).closest("section");
  const third = screen.getByRole("heading", { name: "Compras de repuestos y cobertura de servicio" }).closest("section");
  const fourth = screen.getByRole("heading", { name: "Oportunidad por sucursal" }).closest("section");
  expect(within(first!).getByText("Con servicio", { exact: true })).toBeVisible();
  expect(within(first!).getByText("Sin servicio este año")).toBeVisible();
  expect(within(first!).getByText("Primer servicio registrado")).toBeVisible();
  expect(within(first!).getByText("Recuperados de años anteriores")).toBeVisible();
  expect(within(first!).getByText(/100\s*%/)).toBeVisible();
  expect(within(second!).getByText("Máquinas sin servicio registrado")).toBeVisible();
  expect(within(second!).getByText("Tractores")).toBeVisible();
  expect(within(second!).getByText(/0 de 1/)).toBeVisible();
  expect(within(second!).queryByRole("table")).not.toBeInTheDocument();
  expect(within(third!).queryByText("sin servicio al corte", { exact: true })).not.toBeInTheDocument();
  expect(within(third!).queryByText(/Total de compradores/)).not.toBeInTheDocument();
  expect(within(third!).getByText("Compradores sin servicio")).toBeVisible();
  expect(within(fourth!).getByText("Santa Rita", { exact: true })).toBeVisible();
  const total = within(fourth!).getByRole("row", { name: /^Total / });
  expect(within(total).getAllByRole("cell").slice(0, 3).map(cell => cell.textContent)).toEqual(["1", "1", "1"]);
  for (const panel of [first!, second!, third!, fourth!]) {
    expect(panel).toHaveClass("min-h-[22rem]");
    expect(panel.querySelector(":scope > p")).toBeNull();
    expect(panel.querySelector(".overflow-auto")).toBeNull();
    expect(within(panel).queryByRole("link")).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
  }
});
