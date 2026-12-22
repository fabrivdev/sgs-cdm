import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DeliveryTasks } from "./DeliveryTasks";
import type { DeliveryTask } from "@/lib/machineDeliveryTasks";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "usuario" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const task: DeliveryTask = {
  id: "pendiente", operacion_id: "pedido", np_numero: "NP0100", cliente_nombre: "Cliente de prueba",
  pendiente: "Accesorio de plataforma", proxima_accion: "Confirmar llegada", responsable_id: "compras",
  responsable_nombre: "Ana Compras", es_mio: true, vencimiento: "2026-12-19", llegada_prevista: null,
  fecha_necesaria: null, referencia: null, estado: "EN_GESTION", semaforo: "AMARILLO",
  aviso: "Próximo a vencer", editable: true, actualizado_en: "2026-12-15T12:00:00Z",
  unidad_id: "unidad-1", maquina: "LEXION", chasis: "C850",
  tipo: "SERVICIOS", bloqueada: false, requisitos: [], puede_planificar: true,
};

const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;

beforeEach(() => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  rpc.mockImplementation((name: string) => name === "maquinaria_listar_pendientes_entrega_v3"
    ? { range: async () => ({ data: [task], error: null }) }
    : Promise.resolve({ data: [], error: null }));
});
afterEach(() => { cleanup(); HTMLElement.prototype.scrollIntoView = originalScrollIntoView; vi.unstubAllGlobals(); vi.resetAllMocks(); });

function mount(props: React.ComponentProps<typeof DeliveryTasks>) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}><DeliveryTasks {...props} /></QueryClientProvider>);
}

it("muestra quién debe actuar, qué debe hacer y cuándo, y abre el pedido correspondiente", async () => {
  const onOpenOrder = vi.fn();
  mount({ onOpenOrder });
  await screen.findByText("Confirmar llegada");
  expect(screen.getByText("Ana Compras")).toBeTruthy();
  expect(screen.getByText("19/12/2026")).toBeTruthy();
  expect(screen.getByText("Próximo a vencer")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Ver nota de pedido/ }));
  expect(onOpenOrder).toHaveBeenCalledWith(task);
});

it("abre el pendiente enlazado desde el aviso y guarda los cambios dentro de su NP", async () => {
  mount({ operationId: "pedido", focusedId: task.id });
  const editor = await screen.findByRole("region", { name: "Detalle del pendiente" });
  expect(within(editor).getByLabelText("Orden de servicio")).toBeTruthy();
  expect(within(editor).queryByLabelText("Llegada prevista")).toBeNull();
  fireEvent.change(within(editor).getByLabelText("Próxima acción"), { target: { value: "Reservar repuesto" } });
  fireEvent.click(within(editor).getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("maquinaria_guardar_pendiente_entrega_v3", expect.objectContaining({
    p_operacion_id: "pedido", p_id: task.id, p_proxima_accion: "Reservar repuesto", p_version: task.actualizado_en,
  })));
});

it("muestra el requisito pendiente en la vista personal y limita la edición a la tarea asignada", async () => {
  const requiresParts = { id: "repuesto", pendiente: "Recibir accesorio", estado: "EN_GESTION" };
  rpc.mockImplementation((name: string) => name === "maquinaria_listar_pendientes_entrega_v3"
    ? { range: async () => ({ data: [{ ...task, bloqueada: true, requisitos: [requiresParts], puede_planificar: false }], error: null }) }
    : Promise.resolve({ data: [], error: null }));
  mount({ personal: true, focusedId: task.id });
  const editor = await screen.findByRole("dialog", { name: "Cambiar estado" });
  expect(within(editor).getByText("Para resolver, primero debe completarse Recibir accesorio.")).toBeTruthy();
  expect(within(editor).queryByRole("combobox", { name: "Responsable" })).toBeNull();
  fireEvent.keyDown(within(editor).getByRole("combobox", { name: "Estado" }), { key: "ArrowDown" });
  expect(await screen.findByRole("option", { name: "Resuelto" })).toHaveAttribute("aria-disabled", "true");
  expect(rpc).toHaveBeenCalledWith("maquinaria_listar_pendientes_entrega_v3", expect.objectContaining({ p_personales: true }));
});

it("permite actualizar solo el estado desde Mis pendientes, sin Abrir Operaciones ni reenviar la planificación", async () => {
  mount({ personal: true });
  fireEvent.click(await screen.findByRole("button", { name: /Cambiar estado.*Accesorio de plataforma/ }));
  const dialog = screen.getByRole("dialog", { name: "Cambiar estado" });
  fireEvent.keyDown(within(dialog).getByRole("combobox", { name: "Estado" }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: "Resuelto" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Guardar estado" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("maquinaria_actualizar_estado_pendiente_entrega", {
    p_id: task.id, p_estado: "RESUELTO", p_version: task.actualizado_en,
  }));
  expect(rpc).not.toHaveBeenCalledWith("maquinaria_guardar_pendiente_entrega_v3", expect.anything());
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("registra un pendiente nuevo como Sin iniciar", async () => {
  mount({ operationId: "pedido", machines:[{id:"unidad-1",label:"LEXION · C850"}] });
  fireEvent.click(screen.getByRole("button", { name: "Nuevo pendiente" }));
  const editor = await screen.findByRole("region", { name: "Nuevo pendiente" });
  expect(within(editor).getByRole("combobox", { name: "Estado" })).toHaveTextContent("Sin iniciar");
  fireEvent.change(within(editor).getByLabelText("Pendiente"), { target: { value: "Preparar entrega" } });
  fireEvent.change(within(editor).getByLabelText("Próxima acción"), { target: { value: "Consultar disponibilidad del taller" } });
  fireEvent.change(within(editor).getByLabelText("Vencimiento"), { target: { value: "2026-12-23" } });
  fireEvent.click(within(editor).getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("maquinaria_guardar_pendiente_entrega_v3", expect.objectContaining({
    p_operacion_id: "pedido", p_id: null, p_estado: "SIN_INICIAR", p_unidad_id:"unidad-1",
  })));
});

it("muestra la acción completa en la ficha de la NP y permite abrir la edición", async () => {
  mount({ operationId: "pedido" });
  const list = await screen.findByRole("list", { name: "Pendientes de la nota de pedido" });
  expect(within(list).getByText("Accesorio de plataforma")).toBeTruthy();
  expect(within(list).getByText("Confirmar llegada")).toBeTruthy();
  expect(within(list).getByText("Ana Compras")).toBeTruthy();
  expect(within(list).getByText("19/12/2026")).toBeTruthy();
  fireEvent.click(within(list).getByRole("button", { name: /Editar pendiente/ }));
  expect(await screen.findByRole("region", {name:"Detalle del pendiente"})).toBeTruthy();
});

it("exige elegir una máquina si la nota tiene dos unidades", async () => {
  mount({ operationId: "pedido", machines: [
    {id:"unidad-1",label:"LEXION · C850"}, {id:"unidad-2",label:"CONVIO · C851"},
  ] });
  fireEvent.click(screen.getByRole("button", { name: "Nuevo pendiente" }));
  const editor = await screen.findByRole("region", { name: "Nuevo pendiente" });
  fireEvent.change(within(editor).getByLabelText("Pendiente"), { target: { value: "Preparar plataforma" } });
  fireEvent.change(within(editor).getByLabelText("Próxima acción"), { target: { value: "Instalar accesorio" } });
  fireEvent.change(within(editor).getByLabelText("Vencimiento"), { target: { value: "2026-12-23" } });
  expect(within(editor).getByRole("button", { name: "Guardar" })).toBeDisabled();
  fireEvent.keyDown(within(editor).getByRole("combobox",{name:"Máquina"}), {key:"ArrowDown"});
  fireEvent.click(await screen.findByRole("option",{name:"CONVIO · C851"}));
  fireEvent.click(within(editor).getByRole("button",{name:"Guardar"}));
  await waitFor(()=>expect(rpc).toHaveBeenCalledWith("maquinaria_guardar_pendiente_entrega_v3",
    expect.objectContaining({p_unidad_id:"unidad-2"})));
});
