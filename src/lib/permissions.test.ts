import { describe, expect, it } from "vitest";
import { firstAccessibleRoute, roleHasCapability, SECTION_ROUTES } from "@/lib/permissions";

describe("matriz de permisos", () => {
  it("separa las rutas de Stock y Análisis", () => {
    expect(firstAccessibleRoute(["repuestos"], ["gerencia"], false, ["repuestos.analisis"])).toBe("/repuestos/analisis");
    expect(firstAccessibleRoute(["repuestos"], ["gerencia"], false, ["repuestos.stock"])).toBe("/repuestos");
  });
  it("sustituye Dashboard por Órdenes sin conceder análisis a operativo/jefatura", () => {
    expect(SECTION_ROUTES.some(s => s.id === "servicios.ordenes" && s.route === "/servicios/ordenes")).toBe(true);
    expect(SECTION_ROUTES.map(s => s.id)).not.toContain("servicios.dashboard");
    expect(firstAccessibleRoute(["servicios"], ["gerencia"], false, ["servicios.ordenes"])).toBe("/servicios/ordenes");
    expect(firstAccessibleRoute(["servicios"], ["operativo"], false, ["servicios.ordenes"])).toBe("/sin-acceso");
    expect(roleHasCapability(["jefatura"], "servicios:analizar")).toBe(false);
    expect(roleHasCapability(["admin"], "servicios:analizar")).toBe(true);
  });
  it("no concede modulos por ser administrador", () => {
    expect(firstAccessibleRoute(["parque"], ["admin"], false)).toBe("/parque-ventas");
    expect(firstAccessibleRoute([], ["admin"], false)).toBe("/admin");
  });

  it("respeta la primera sección habilitada dentro de un módulo", () => {
    expect(firstAccessibleRoute(["parque"], ["jefatura"], false, ["parque.stock"])).toBe("/parque-stock");
    expect(firstAccessibleRoute(["parque"], ["jefatura"], false, ["parque.stock_proyectado"])).toBe("/parque-stock-proyectado");
    expect(firstAccessibleRoute(["parque"], ["jefatura"], false, ["parque.importaciones"])).toBe("/parque-importaciones");
  });

  it("registra Flota como sección propia de Servicios", () => {
    expect(SECTION_ROUTES).toContainEqual({ id: "servicios.flota", module: "servicios", route: "/servicios/flota" });
    expect(firstAccessibleRoute(["servicios"], ["jefatura"], false, ["servicios.flota"])).toBe("/servicios/flota");
  });

  it("permite entrar a Entregas con su sección específica y sin acceso a Parque", () => {
    expect(firstAccessibleRoute([], ["operativo"], false, ["entregas.aprobaciones"])).toBe("/entregas");
    expect(firstAccessibleRoute(["entregas"], ["operativo"], false)).toBe("/sin-acceso");
    expect(firstAccessibleRoute(["parque"], ["operativo"], false, ["parque.operaciones"])).toBe("/parque-operaciones");
  });

  it("no publica las vistas retiradas como secciones funcionales", () => {
    const sectionIds = SECTION_ROUTES.map((section) => section.id);
    expect(sectionIds).not.toContain("servicios.agenda");
    expect(sectionIds).not.toContain("servicios.historial");
  });

  it("reserva el acceso global para el superadministrador", () => {
    expect(firstAccessibleRoute([], ["admin"], true)).toBe("/");
    expect(firstAccessibleRoute([], ["superadmin"], false)).toBe("/");
    expect(roleHasCapability(["superadmin"], "administracion:gestionar")).toBe(true);
    expect(roleHasCapability(["superadmin"], "parque:eliminar")).toBe(true);
  });

  it("diferencia consulta, gestion y ejecucion", () => {
    expect(roleHasCapability(["gerencia"], "dashboard:ver")).toBe(true);
    expect(roleHasCapability(["gerencia"], "servicios:gestionar")).toBe(false);
    expect(roleHasCapability(["jefatura"], "parque:gestionar")).toBe(true);
    expect(roleHasCapability(["jefatura"], "parque:eliminar")).toBe(false);
    expect(roleHasCapability(["operativo"], "servicios:ejecutar")).toBe(true);
    expect(roleHasCapability(["operativo"], "datos:exportar")).toBe(false);
  });
});
