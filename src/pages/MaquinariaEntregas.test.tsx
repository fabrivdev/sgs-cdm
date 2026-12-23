import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MaquinariaEntregas from "./MaquinariaEntregas";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), width: 1400 }));
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: (breakpoint = 768) => mocks.width < breakpoint,
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: "admin" }, isAdmin: true, roles: [], hasSectionAccess: () => true, hasModuloAccess: () => false,
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([390, 1440])("abre la máquina de la fila en el panel de SIG a %i px", async (width) => {
  mocks.width = width;
  const controles = { comercial: "pendiente", documentos: "pendiente", servicios: "listo", gerencia: "bloqueado" };
  const units = [
    {
      id: "u1", operacion_id: "np-id", np: "NP001", cliente: "Cliente A", modelo: "LEXION 7600", chasis: "C850",
      numero: 1, controles, etapa: "comercial", stock: "stock", facturada: false, entregada_en: null, bloqueada: false, en_circuito: true,
    },
    {
      id: "u2", operacion_id: "np-id", np: "NP001", cliente: "Cliente A", modelo: "CONVIO 1230", chasis: null,
      numero: 1, etapa: null, stock: "transito", facturada: false, entregada_en: null, bloqueada: false, en_circuito: false,
    },
  ];
  const origin = { ...units[0], id: "origin", np: "NP0351", modelo: "JAGUAR 950", chasis: "50205288" };
  let sentAt: string | null = null;
  mocks.rpc.mockClear().mockImplementation(async (name, args) => {
    const unit = [...units,origin].find(row => row.id === args.p_unidad);
    if (name === "maquinaria_marcas_bandeja_entregas") return { data: [{ marca: "CLAAS" }] };
    if (name === "maquinaria_resumen_pendientes_maquina") return { data: [
      { unidad_id: "u1", tipo: "REPUESTOS", cantidad: 2, vencidos: 1 },
    ] };
    if (name === "maquinaria_origenes_pendientes_maquina") return { data: [
      { unidad_id: "u1", origen_id: origin.id, np: origin.np, modelo: origin.modelo, chasis: origin.chasis },
    ] };
    if (name === "maquinaria_bandeja_entrega_unidades") return { data: units };
    if (name === "maquinaria_ver_entrega_fisica") return { data: { ...unit, registro: null, puede_registrar: false } };
    if (name === "maquinaria_marcar_entrega_enviada" && unit?.id === origin.id) {
      sentAt = "2026-12-23T14:00:00Z";
      return { data: null };
    }
    if (name === "maquinaria_ver_aprobacion_maquina") return { data: {
      ...unit, disponible: true, accion_mia: true, historial: [], venta_documentacion: { importe: "100.00", moneda: "USD" },
      controles: unit?.id === origin.id ? { comercial: "listo", documentos: "listo", servicios: "listo", gerencia: "listo" } : controles,
      puede_enviar: unit?.id === origin.id && !sentAt, enviado_en: unit?.id === origin.id ? sentAt : null,
      acciones: { comercial: true, documentos: true, servicios: false, gerencia: false },
      personas: { admin: true, comercial: { nombre: "Administración", mio: true },
        documentos: { nombre: "Blanca Silva" }, servicios: { nombre: "Juliana Beck" }, gerencia: { nombre: "Diego Barreiro" } },
      control: { bloqueada: false, pendientes: [], maquinas: [] },
    } };
    throw new Error(name);
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><MaquinariaEntregas /></MemoryRouter></QueryClientProvider>);
  const phone = width < 640;
  const list = await screen.findByRole(phone ? "list" : "table", { name: "Entregas de máquinas" });
  await within(list).findByText("LEXION 7600");
  expect(within(list).getAllByRole(phone ? "listitem" : "row")).toHaveLength(phone ? 2 : 3);
  expect(within(list).queryByText("Juliana Beck")).toBeNull();
  expect(within(list).getByLabelText("1 de 5 controles listos")).toBeTruthy();
  expect(within(list).getByText("CONVIO 1230")).toBeTruthy();
  if (phone) {
    expect(within(list).getAllByText("Cliente A", { exact: false })).toHaveLength(2);
    expect(within(list).queryByText("Sin pendientes abiertos")).toBeNull();
  }
  const pendingButtons = await within(list).findAllByRole("button",{name:"2 pendientes de la máquina · Vínculo a NP0351"});
  expect(pendingButtons).toHaveLength(1);
  fireEvent.click(pendingButtons[0]);
  expect(await screen.findByText("Pendientes abiertos de la máquina")).toBeTruthy();
  expect(screen.getByText("Repuestos")).toBeTruthy();
  expect(screen.getByText("1 vencido")).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:/NP0351 · JAGUAR 950/}));
  const originPanel = await screen.findByRole("dialog");
  expect(await within(originPanel).findByRole("heading",{name:"NP0351 · JAGUAR 950"})).toBeTruthy();
  expect(mocks.rpc).toHaveBeenCalledWith("maquinaria_ver_entrega_fisica",{p_unidad:"origin"});
  fireEvent.click(await within(originPanel).findByRole("button", { name: "Confirmar envío" }));
  expect(await within(originPanel).findByText("5 de 5 listos")).toBeTruthy();
  expect(mocks.rpc).toHaveBeenCalledWith("maquinaria_marcar_entrega_enviada", { p_unidad: "origin" });
  fireEvent.click(within(originPanel).getByRole("button",{name:"Cerrar"}));
  fireEvent.click(within(list).getByRole("button", { name: /abrir NP001 LEXION/i }));

  const panel = await screen.findByRole("dialog");
  expect(await within(panel).findByText("JULIANA BECK")).toBeTruthy();
  if (phone) fireEvent.click(within(panel).getByRole("button", { name: /^Entrega Administración/i }));
  expect(within(panel).getByRole("button", { name: /guardar fecha/i })).toBeTruthy();
  expect(within(panel).queryByText("Adjuntar factura")).toBeNull();
  if (phone) fireEvent.click(within(panel).getByRole("button", { name: "Volver a controles" }));
  const financeControl = within(panel).getByRole("button", { name: /financiero blanca silva/i });
  fireEvent.click(financeControl);
  if (phone) expect(within(panel).queryByRole("button", { name: /financiero blanca silva/i })).toBeNull();
  expect(within(panel).getByRole("button", { name: /dar ok financiero/i })).toBeTruthy();
  expect((within(panel).getByRole("button", { name: /dar ok financiero/i }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(within(panel).getByRole("button", { name: "Agregar Crédito directo" }));
  const creditAmount = within(panel).getByLabelText("Importe de Crédito directo") as HTMLInputElement;
  expect(creditAmount.value).toBe("100,00");
  fireEvent.change(creditAmount, { target: { value: "60" } });
  fireEvent.click(within(panel).getByRole("button", { name: "Agregar Financiación bancaria" }));
  expect(within(panel).queryByLabelText("Importe de Crédito directo")).toBeNull();
  expect((within(panel).getByLabelText("Importe de Financiación bancaria") as HTMLInputElement).value).toBe("40,00");
  expect(within(panel).queryByRole("checkbox", { name: /banco aprobó/i })).toBeNull();
  fireEvent.click(within(panel).getByRole("button", { name: "Quitar Financiación bancaria" }));
  fireEvent.click(within(panel).getByRole("button", { name: /Crédito directo.*Pendiente/ }));
  expect((within(panel).getByLabelText("Importe de Crédito directo") as HTMLInputElement).value).toBe("60");
  fireEvent.change(within(panel).getByLabelText("Importe de Crédito directo"), { target: { value: "100" } });
  fireEvent.click(within(panel).getByRole("checkbox", { name: "Riesgos aprobó el importe" }));
  fireEvent.click(within(panel).getByRole("checkbox", { name: "Contrato firmado" }));
  fireEvent.click(within(panel).getByRole("checkbox", { name: "Revisé todos los tramos antes de la entrega" }));
  expect((within(panel).getByRole("button", { name: /dar ok financiero/i }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(within(panel).getByRole("checkbox", { name: "Pagaré firmado" }));
  fireEvent.click(within(panel).getByRole("checkbox", { name: "Revisé todos los tramos antes de la entrega" }));
  fireEvent.change(within(panel).getByRole("textbox", { name: "Observación del control" }), { target: { value: "Intervención administrativa" } });
  expect((within(panel).getByRole("button", { name: /dar ok financiero/i }) as HTMLButtonElement).disabled).toBe(false);
  if (phone) {
    fireEvent.click(within(panel).getByRole("button", { name: "Volver a controles" }));
    expect(within(panel).queryByRole("button", { name: /dar ok financiero/i })).toBeNull();
    fireEvent.click(financeControl);
    expect((within(panel).getByLabelText("Importe de Crédito directo") as HTMLInputElement).value).toBe("100");
    fireEvent.click(within(panel).getByRole("button", { name: "Volver a controles" }));
  }
  expect(within(panel).getByText("BLANCA SILVA")).toBeTruthy();
  const observation = within(panel).getByRole("button", { name: "Agregar observación" });
  expect(observation.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(observation);
  expect(within(panel).getByLabelText("Etapa de la observación").textContent).toBe("Financiero");
  expect(within(panel).getByRole("button", { name: "Guardar observación" })).toBeTruthy();
  fireEvent.click(observation);
  expect(within(panel).queryByRole("button", { name: "Guardar observación" })).toBeNull();
  expect(mocks.rpc).toHaveBeenCalledWith("maquinaria_ver_aprobacion_maquina", { p_unidad: "u1" });
  expect(mocks.rpc).not.toHaveBeenCalledWith("maquinaria_ver_aprobacion_maquina", { p_unidad: "u2" });
}, 10000);

it("regulariza solo los controles con fecha y los muestra en el historial de la máquina entregada", async () => {
  mocks.width = 390;
  const unit = {
    id: "u1", operacion_id: "np-id", np: "NP001", cliente: "Cliente A", modelo: "LEXION 7600", chasis: "C850",
    numero: 1, stock: "entregada", facturada: true, entregada_en: "2026-06-15", puede_registrar: false,
    registro: { fecha: "2026-06-15", version: 1 }, en_circuito: false,
  };
  const detail = {
    ...unit, version: null, disponible: false, historial: [],
    controles: { comercial: "listo", documentos: "pendiente", servicios: "listo", gerencia: "listo", logistica: "pendiente" },
    acciones: { comercial: false, documentos: false, servicios: false, gerencia: false },
    personas: { admin: true, comercial: { nombre: "Administración" }, documentos: { nombre: "Administración" },
      servicios: { nombre: "Juliana Beck" }, gerencia: { nombre: "Diego Barreiro" } },
    regularizar_hasta: "2026-06-15",
  };
  mocks.rpc.mockClear().mockImplementation(async (name) => {
    if (name === "maquinaria_bandeja_entrega_unidades" || name === "maquinaria_marcas_bandeja_entregas") return { data: [] };
    if (name === "maquinaria_ver_entrega_fisica") return { data: unit };
    if (name === "maquinaria_ver_aprobacion_maquina") return { data: detail };
    if (name === "maquinaria_regularizar_entrega_anterior") return { data: {
      ...detail, controles: { ...detail.controles, documentos: "listo", logistica: "listo" },
      regularizaciones: { documentos: "2026-06-10", logistica: "2026-06-14" },
      historial: [{ id: 1, accion: "regularizacion", etapa: "documentos", actor: "Administrador",
        fecha: "2026-06-16T12:00:00Z", fecha_control: "2026-06-10", motivo: "Acta revisada", menciones: [] }],
    } };
    throw new Error(name);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/entregas?unidad=u1"]}>
    <MaquinariaEntregas />
  </MemoryRouter></QueryClientProvider>);
  const panel = await screen.findByRole("dialog");
  fireEvent.click(await within(panel).findByText("Regularizar entrega anterior"));
  expect(within(panel).queryByText("Pendiente de despacho")).toBeNull();
  expect(within(panel).queryByRole("button", { name: "Confirmar envío" })).toBeNull();
  fireEvent.change(within(panel).getByLabelText("Financiero"), { target: { value: "2026-06-10" } });
  fireEvent.change(within(panel).getByLabelText("Fecha real de envío (Logística)"), { target: { value: "2026-06-14" } });
  fireEvent.change(within(panel).getByLabelText("Respaldo de los controles"), { target: { value: "Acta revisada" } });
  fireEvent.click(within(panel).getByRole("button", { name: "Guardar regularización" }));
  expect(await within(panel).findByText("Confirmado fuera de SIG · Financiero · Administrador")).toBeTruthy();
  expect(within(panel).getByText("5 de 5 listos")).toBeTruthy();
  expect(within(panel).getByText("Regularizado")).toBeTruthy();
  expect(mocks.rpc).toHaveBeenCalledWith("maquinaria_regularizar_entrega_anterior", {
    p_unidad: "u1", p_fechas: { documentos: "2026-06-10", logistica: "2026-06-14" }, p_motivo: "Acta revisada",
  });
});
