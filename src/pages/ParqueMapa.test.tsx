import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ParqueMapa from "./ParqueMapa";

const mocks = vi.hoisted(() => ({ canEdit: true }));
const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype,"scrollIntoView");

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "user" }, can: () => mocks.canEdit, hasSectionAccess: () => true }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (table: string) => {
    const request = { table, select: () => request, eq: () => request, order: () => request, abortSignal: () => request };
    return request;
  } },
}));
vi.mock("@/hooks/useCatalogos", () => ({
  cargarTodo: async ({ table }: { table: string }) => table === "clientes"
    ? [{ id: "alias", nombre: "Productora", ruc: "123-4", localidad: null, region: null },
      { id: "master", nombre: "Productora SA", ruc: "123-4", localidad: "Santa Rita", region: "Alto Paraná" }]
    : [{ id: "unit", cliente_id: "alias", modelo_tipo: "LEXION", serie: "C850", marca: "CLAAS", activo: true }],
}));
vi.mock("@/components/parque/ClientePanel", () => ({
  ClientePanel: ({ clienteId }: { clienteId: string }) => <p>Ficha {clienteId}</p>,
}));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  Object.defineProperty(Element.prototype,"scrollIntoView",{ configurable: true, value: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (originalScrollIntoView) Object.defineProperty(Element.prototype,"scrollIntoView",originalScrollIntoView);
  else Reflect.deleteProperty(Element.prototype,"scrollIntoView");
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ParqueMapa /></QueryClientProvider>);
}

it("abre la ficha del cliente realmente asociado a la máquina sin ubicación", async () => {
  mocks.canEdit = true;
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Revisar ubicaciones" }));
  fireEvent.change(screen.getByPlaceholderText("Buscar cliente, modelo o chasis"),{ target: { value: "C850" } });
  const list = await screen.findByRole("listbox");
  fireEvent.click(within(list).getByRole("option", { name: /C850/ }));
  expect(await screen.findByText("Ficha alias")).toBeTruthy();
});

it("mantiene la consulta del mapa para cuentas sin permiso de gestión", async () => {
  mocks.canEdit = false;
  mount();
  await screen.findByRole("button", { name: "Sin ubicación" });
  expect(screen.queryByRole("button", { name: "Revisar ubicaciones" })).toBeNull();
});
