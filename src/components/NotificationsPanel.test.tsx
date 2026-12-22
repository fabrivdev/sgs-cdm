import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { NotificationsPanel } from "./NotificationsPanel";

const mocks = vi.hoisted(() => ({
  user: { id: "responsable" },
  operations: false,
  rpc: vi.fn(),
  from: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: mocks }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: mocks.user, isAdmin: false,
    hasSectionAccess: (name: string) => name === "parque.operaciones" && mocks.operations,
    hasModuloAccess: (name: string) => name === "parque" && mocks.operations,
  }),
}));
vi.mock("@/lib/machineDeliveryTradeIn",()=>({useTradeInAlerts:()=>({query:{data:[]},seen:{mutate:vi.fn()}})}));
vi.mock("@/lib/machineDeliveryDispatch", () => ({
  useDeliveryDispatchAlerts: () => ({ data: [] }), useConfirmDeliveryDispatch: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/components/parque/MachineSaleNotificationDialog", () => ({ MachineSaleNotificationDialog: () => null }));
vi.mock("@/components/parque/MachineStockReturnNotificationDialog", () => ({ MachineStockReturnNotificationDialog: () => null }));

afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

function Location() {
  const location = useLocation();
  return <span>{location.pathname + location.search}</span>;
}

it.each([false, true])("abre la tarea asignada en Mis pendientes cuando el permiso de Operaciones es %s", async operations => {
  mocks.operations = operations;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const channel = { on: vi.fn().mockReturnThis(), subscribe: vi.fn().mockReturnThis() };
  mocks.channel.mockReturnValue(channel);
  mocks.from.mockReturnValue({ select: () => ({ or: () => ({ order: () => ({
    limit: async () => ({ data: [], error: null }),
  }) }) }) });
  const alert = {
    id: "aviso", pendiente_id: "tarea", operacion_id: "pedido", np_numero: "NP001",
    pendiente: "Coordinar retiro", proxima_accion: "Llamar a logística", vencimiento: "2027-01-03",
  };
  let assigned = false;
  mocks.rpc.mockImplementation((name: string) => {
    if (name === "maquinaria_listar_avisos_asignacion_entrega")
      return { range: async () => ({ data: assigned ? [alert] : [], error: null }) };
    if (name === "maquinaria_listar_pendientes_entrega_v3")
      return { range: async () => ({ data: [], error: null }) };
    if (name === "maquinaria_marcar_aviso_asignacion_entrega_visto") {
      assigned = false;
      return Promise.resolve({ error: null });
    }
    throw new Error(name);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter>
    <NotificationsPanel count={0} /><Location />
  </MemoryRouter></QueryClientProvider>);

  await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("maquinaria_listar_avisos_asignacion_entrega"));
  expect(screen.getByRole("button", {name:"Notificaciones"})).not.toHaveTextContent("1");
  expect(channel.on.mock.calls[0][1]).toMatchObject({event:"INSERT", filter:"destinatario_id=eq.responsable"});
  assigned = true;
  act(() => channel.on.mock.calls[0][2]());
  await waitFor(() => expect(screen.getByRole("button", {name:"Notificaciones"})).toHaveTextContent("1"));
  fireEvent.click(screen.getByRole("button", {name:"Notificaciones"}));
  fireEvent.click(await screen.findByRole("button", {name:/Coordinar retiro.*Pendiente de entrega asignado/}));
  expect(await screen.findByText("/mis-pendientes-entrega?pendiente=tarea")).toBeTruthy();
  expect(mocks.rpc).toHaveBeenCalledWith("maquinaria_marcar_aviso_asignacion_entrega_visto",{p_id:"aviso"});
  await waitFor(() => expect(screen.getByRole("button", {name:"Notificaciones"})).not.toHaveTextContent("1"));
});
