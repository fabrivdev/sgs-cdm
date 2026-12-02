import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it } from "vitest";
import { OpportunitiesTab } from "./OpportunitiesTab";

afterEach(cleanup);

it("renders both rankings at the same height without links or action controls", () => {
  const userId = "test-user";
  const current = { from: "2026-01-01", to: "2026-11-30" };
  const previous = { from: "2025-01-01", to: "2025-11-30" };
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["servicios-informe-operativo", userId, current.to], [
    { os_numero: "01-1", fecha_abierta_os: "2025-05-02", fecha_cierre_os: "2025-05-03", situacion_os: "Cerrada", cliente_nombre: "AGRO UNO" },
  ]);
  client.setQueryData(["oportunidades-repuestos-servicio", userId, current.from, current.to], {
    ...current, owners: ["C1"], parts: [["C1", "2026-01-15", 100]], services: [], uncertainOwners: [],
  });
  client.setQueryData(["oportunidades-parque-activo", userId], [
    { id: "1", serie: "P43001", cliente_id: "C1", clientes: { nombre: "AGRO DOS" } },
  ]);
  render(<QueryClientProvider client={client}><OpportunitiesTab userId={userId} current={current} previous={previous} canSeeParts /></QueryClientProvider>);
  const first = screen.getByRole("heading", { name: "Clientes por recuperar" }).closest("section");
  const second = screen.getByRole("heading", { name: "Clientes con repuestos y sin servicio" }).closest("section");
  expect(first).toHaveClass("h-[22rem]");
  expect(second).toHaveClass("h-[22rem]");
  for (const [panel, name] of [[first!, "AGRO UNO"], [second!, "AGRO DOS"]] as const) {
    expect(within(panel).getByText(name)).toBeVisible();
    expect(within(panel).queryByRole("link")).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button")).not.toBeInTheDocument();
  }
});
