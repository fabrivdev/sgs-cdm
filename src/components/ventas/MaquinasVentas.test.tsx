import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MaquinasExplorer, MaquinasPanorama, type MaquinasDashboardResponse } from "./MaquinasVentas";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/components/ventas/MachineHistorySheet", () => ({ MachineHistorySheet: () => null }));
const pendingRpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: pendingRpc } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ can: () => true, user: { id: "sales" }, hasSectionAccess: () => true }) }));
afterEach(cleanup);

const data: MaquinasDashboardResponse = {
  resumen: { venta_bruta: 300000, notas_credito_monto: 20000, total: 280000, facturas: 2, clientes: 2, vendidas: 1, notas_credito: 1, netas: 0, promedio_unidad: 0, nuevas: 1, usadas: 0 },
  periodos: [], por_maquina: [], por_modelo: [], dimensiones: { marcas: ["HORSCH"], tipos: ["SEMBRADORAS"] },
  lineas: [
    { id: "1", fecha: "2026-08-20", factura: "001", cliente_facturado: "Cliente A", sucursal: "Santa Rita", facturado: 300000, es_nota_credito: false, unidades: 1, marca: "HORSCH", tipo_maquina: "SEMBRADORAS", modelo: "MAESTRO 18.50", chasis: "24491421", comercial: "000007 - Carlos Benitez", condicion: "NUEVA", metodologia: "actual" },
    { id: "2", fecha: "2026-08-21", factura: "002", cliente_facturado: "Cliente B", sucursal: "Santa Rita", facturado: -20000, es_nota_credito: true, unidades: -1, marca: "HORSCH", tipo_maquina: "SEMBRADORAS", modelo: "MAESTRO 18.50", chasis: "24491422", comercial: "CARLOS JAVIER BENITEZ ZARZA", condicion: null, metodologia: "actual" },
  ],
};

function setup() {
  return render(<MaquinasExplorer data={data} loading={false} error={null} desde="2026-08-01" hasta="2026-08-31" />);
}

describe("Ventas de Máquinas", () => {
  it("combina ventas y pedidos pendientes por vendedor y conserva vendedores sin facturas", async () => {
    pendingRpc.mockReturnValue({ abortSignal: async () => ({ error: null, data: [
      { comercial: "Carlos", unidades: 2, unidades_valoradas_usd: 1, monto_usd: 140000.99 },
      { comercial: "Bruno", unidades: 1, unidades_valoradas_usd: 0, monto_usd: null },
    ] }) });
    const filters = { sucursal: "TODAS", buscar: "", marca: "HORSCH", tipoMaquina: "", vendedor: "" };
    const client = new QueryClient();
    const { rerender } = render(<QueryClientProvider client={client}>
      <MaquinasExplorer data={data} loading={false} error={null} desde="2026-08-01" hasta="2026-08-31" pendingFilters={filters} />
    </QueryClientProvider>);
    fireEvent.click(screen.getByRole("button", { name: "Vendedores" }));
    expect(await screen.findByText("BRUNO")).toBeInTheDocument();
    expect(screen.getByText("CARLOS BENITEZ").closest(".grid")).toHaveTextContent("≥ $ 140.000,99");
    expect(screen.getByText("CARLOS BENITEZ").closest(".grid")).toHaveTextContent("$ 280.000");
    expect(pendingRpc).toHaveBeenCalledWith("ventas_maquinas_pendientes_v1",
      expect.objectContaining({ p_desde: "2026-08-01", p_hasta: "2026-08-31", p_marca: "HORSCH" }));
    rerender(<QueryClientProvider client={client}>
      <MaquinasExplorer data={data} loading={false} error={null} desde="2026-08-01" hasta="2026-08-31"
        pendingFilters={{ ...filters, sucursal: "Santa Rita" }} />
    </QueryClientProvider>);
    expect(screen.queryByText("BRUNO")).not.toBeInTheDocument();
    expect(screen.getAllByTitle(/Pendientes disponibles con todas las sucursales/)).toHaveLength(2);
  });
  it("matches summary quantity and money headings to their rows", () => {
    const view = setup();
    const header = Array.from(view.container.querySelectorAll('.grid')).find(node => node.firstElementChild?.textContent === 'Marca')!;
    expect(header.children[1]).toHaveClass('text-center');
    expect(header.children[6]).toHaveClass('text-right');
    const row = screen.getByText('HORSCH').closest('.grid')!;
    expect(row.children[1]).toHaveClass('text-center');
    expect(row.children[6]).toHaveClass('text-right');
    expect(header).toHaveClass('text-left');
    expect(header).toHaveTextContent('Facturación Neta');
    expect(header).toHaveTextContent('Unidades devueltas');
    expect(header.children[2]).toHaveClass('text-center');
    expect(row.children[2]).toHaveTextContent('1');
  });
  it("matches period and detail heading alignment to their values", () => {
    const panorama = render(<MaquinasPanorama data={{ ...data, periodos: [{ ...data.resumen, periodo: "2026-08-01" }] }}
      loading={false} error={null} periodMode="mes" selectedPeriod={null} onSelectPeriod={() => undefined} />);
    expect(screen.getByText("Período").closest("button")).toHaveClass("justify-start");
    expect(screen.getByText("Clientes").closest("button")).toHaveClass("justify-center");
    expect(screen.getByText("Nota de crédito").closest("button")).toHaveClass("justify-end");
    expect(screen.getByText("Facturación Neta").closest("button")).toHaveClass("justify-end");
    const period = screen.getByText("Total del período").parentElement!;
    expect(period.children[4]).toHaveClass("text-center");
    expect(period.children[1]).toHaveClass("text-right");
    panorama.unmount();
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Detalle" }));
    for (const header of screen.getAllByRole("columnheader")) {
      expect(header).toHaveClass(header.textContent === "Facturación Neta" ? "text-right" : "text-left");
    }
    const row = screen.getByText("Cliente A").closest("tr")!;
    expect(row.lastElementChild).toHaveClass("text-right");
  });
  it("muestra el total del rango en las mismas columnas sin duplicar clientes y facturas", () => {
    const panorama = { ...data, periodos: [
      { ...data.resumen, periodo: "2026-07-01", total: 300000, nuevas: 1, notas_credito: 0, netas: 1 },
      { ...data.resumen, periodo: "2026-08-01", total: -20000, nuevas: 0, notas_credito: 1, netas: -1 },
    ] };
    render(<MaquinasPanorama data={panorama} loading={false} error={null} periodMode="mes"
      selectedPeriod={null} onSelectPeriod={() => undefined} />);
    const total = screen.getByText("Total del período").parentElement!;
    expect(Array.from(total.children).map(cell => cell.textContent)).toEqual([
      "Total del período", "$ 280.000", "$ 300.000", "$ -20.000", "2", "2", "\u2014", "\u2014", "100%",
    ]);
    expect(total.tagName).not.toBe("BUTTON");
  });
  it("keeps custom brands and their Operaciones colors in the invoice list", () => {
    const brandedData = { ...data, lineas: data.lineas.map((line, index) => ({ ...line, marca: index ? "NB MAQUINAS" : "JOHN DEERE" })) };
    render(<MaquinasExplorer data={brandedData} loading={false} error={null} desde="2026-08-01" hasta="2026-08-31" />);
    fireEvent.click(screen.getByRole("button", { name: "Detalle" }));
    expect(screen.getByTitle("JOHN DEERE")).toHaveTextContent("JOHN DEERE");
    expect(screen.getByTitle("NB")).toHaveTextContent("NB");
    expect(screen.queryByText("OTROS")).not.toBeInTheDocument();
    expect(screen.getByText("$ 300.000")).toBeInTheDocument();
  });
  it("uses the same Oscar identity in the seller summary and invoice detail", () => {
    const oscarData = { ...data, lineas: data.lineas.map((line, index) => ({ ...line, comercial: index ? "OSCAR DANIEL BENITEZ MEZA" : "000006 - Oscar Benítez" })) };
    render(<MaquinasExplorer data={oscarData} loading={false} error={null} desde="2026-08-01" hasta="2026-08-31" />);
    fireEvent.click(screen.getByRole("button", { name: "Vendedores" }));
    expect(screen.getAllByText("OSCAR BENITEZ")).toHaveLength(1);
    expect(screen.getByText("$ 280.000")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Detalle" }));
    expect(screen.getAllByText("OSCAR BENITEZ")).toHaveLength(2);
    expect(screen.queryByText("OSCAR MEZA")).not.toBeInTheDocument();
  });
  it("unifies Campos in customer grouping and invoice detail across systems", () => {
    const camposData = { ...data, lineas: data.lineas.map((line, index) => ({ ...line, cliente_facturado: index ? 'CAMPOS DEL MANANA S.A. - SANTA RITA' : 'campos del mañana SA (OTRA SEDE)' })) };
    render(<MaquinasExplorer data={camposData} loading={false} error={null} desde="2026-08-01" hasta="2026-08-31" />);
    fireEvent.click(screen.getByRole('button', { name: 'Clientes' }));
    expect(screen.getAllByText('CAMPOS DEL MAÑANA S.A.')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Detalle' }));
    expect(screen.getAllByText('CAMPOS DEL MAÑANA S.A.')).toHaveLength(2);
    expect(screen.queryByText(/SANTA RITA/)).not.toBeInTheDocument();
  });
  it("separa ventas, notas de crédito y unidades netas", () => {
    setup();
    expect(screen.queryByText("Nuevas vendidas")).not.toBeInTheDocument();
    expect(screen.queryByText("Usadas vendidas")).not.toBeInTheDocument();
    expect(screen.getByText("Condición")).toBeInTheDocument();
    expect(screen.getAllByText("Netas").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Nueva").length).toBeGreaterThan(0);
    expect(screen.queryByText("Sin identificar")).not.toBeInTheDocument();
    expect(screen.getByText("Marca")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vendedores" }));
    expect(screen.getByText("CARLOS BENITEZ")).toBeInTheDocument();
  });

  it("agrupa el alias confirmado Carlos sin sumar clientes o facturas duplicados", () => {
    const aliasData: MaquinasDashboardResponse = {
      ...data,
      resumen: { ...data.resumen, total: 50, facturas: 3, clientes: 2, vendidas: 2, notas_credito: 1, netas: 1 },
      lineas: [
        { ...data.lineas[0], factura: "V-1", cliente_facturado: "Cliente A", comercial: "CARLOS BENITEZ", facturado: 100, unidades: 1 },
        { ...data.lineas[1], factura: "NC-1", cliente_facturado: "Cliente A", comercial: "CARLOS", facturado: -100, unidades: -1 },
        { ...data.lineas[0], id: "3", factura: "V-2", cliente_facturado: "Cliente B", comercial: "CARLOS ACOSTA", facturado: 50, unidades: 1 },
      ],
    };
    render(<MaquinasExplorer data={aliasData} loading={false} error={null} desde="2026-08-01" hasta="2026-08-31" />);
    fireEvent.click(screen.getByRole("button", { name: "Vendedores" }));

    const benitez = screen.getByText("CARLOS BENITEZ").closest(".grid")!;
    expect(Array.from(benitez.children).map(cell => cell.textContent)).toEqual([
      "CARLOS BENITEZ", "1", "1", "0", "1", "2", "$ 0", "0%",
    ]);
    const acosta = screen.getByText("CARLOS ACOSTA").closest(".grid")!;
    expect(Array.from(acosta.children).map(cell => cell.textContent)).toEqual([
      "CARLOS ACOSTA", "1", "0", "1", "1", "1", "$ 50", "100%",
    ]);
    expect(screen.queryByText("CARLOS")).not.toBeInTheDocument();
  });

  it("agrupa por marca y tipo y permite ver el modelo", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Máquinas" }));
    const groupRow = screen.getByRole("button", { name: /HORSCH SEMBRADORAS/ });
    fireEvent.click(groupRow);
    expect(screen.getByText("MAESTRO 18.50")).toBeInTheDocument();
  });

  it("muestra vendedor y el chasis como texto plano, sin origen ni situación", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Detalle" }));
    expect(screen.queryByText("NP")).not.toBeInTheDocument();
    expect(screen.getByText("Vendedor")).toBeInTheDocument();
    expect(screen.getByText("Tipo")).toBeInTheDocument();
    expect(screen.queryByText("Origen")).not.toBeInTheDocument();
    expect(screen.queryByText("Situación")).not.toBeInTheDocument();
    expect(screen.getAllByText("CARLOS BENITEZ")).toHaveLength(2);
    expect(screen.getByText("24491421")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "24491421" })).not.toBeInTheDocument();
  });
});
