import type { Role } from "@/lib/constants";

export const SECTION_ROUTES = [
  { id: "servicios.ventas", module: "servicios", route: "/servicios/ventas" },
  { id: "servicios.planificador", module: "servicios", route: "/" },
  { id: "servicios.trabajos", module: "servicios", route: "/trabajos" },
  { id: "servicios.calendario", module: "servicios", route: "/calendario" },
  { id: "servicios.ordenes", module: "servicios", route: "/servicios/ordenes" },
  { id: "servicios.controles_maquinas", module: "servicios", route: "/servicios/controles-maquinas" },
  { id: "servicios.flota", module: "servicios", route: "/servicios/flota" },
  { id: "servicios.comisiones", module: "servicios", route: "/comisiones" },
  { id: "parque.ventas", module: "parque", route: "/parque-ventas" },
  { id: "parque.clientes", module: "parque", route: "/parque-clientes" },
  { id: "parque.maquinas", module: "parque", route: "/parque-maquinas" },
  { id: "parque.stock", module: "parque", route: "/parque-stock" },
  { id: "parque.stock_proyectado", module: "parque", route: "/parque-stock-proyectado" },
  { id: "parque.operaciones", module: "parque", route: "/parque-operaciones" },
  { id: "parque.importaciones", module: "parque", route: "/parque-importaciones" },
  { id: "entregas.aprobaciones", module: "entregas", route: "/entregas" },
  { id: "repuestos.ventas", module: "repuestos", route: "/repuestos/ventas" },
  { id: "repuestos.historico", module: "repuestos", route: "/repuestos/historico" },
  { id: "repuestos.stock", module: "repuestos", route: "/repuestos" },
  { id: "repuestos.analisis", module: "repuestos", route: "/repuestos/analisis" },
  { id: "repuestos.compras", module: "repuestos", route: "/repuestos/compras" },
  { id: "repuestos.sugerencias", module: "repuestos", route: "/repuestos/sugerencias" },
  { id: "mercado.tractores", module: "mercado", route: "/mercado/tractores" },
  { id: "mercado.cosechadoras", module: "mercado", route: "/mercado/cosechadoras" },
  { id: "mercado.sembradoras", module: "mercado", route: "/mercado/sembradoras" },
  { id: "mercado.pulverizadores", module: "mercado", route: "/mercado/pulverizadores" },
  { id: "mercado.market_share", module: "mercado", route: "/mercado/market-share" },
  { id: "admin.usuarios", module: "admin", route: "/admin" },
  { id: "admin.importaciones", module: "admin", route: "/admin" },
  { id: "admin.parametros", module: "admin", route: "/admin" },
] as const;

// Legacy read permission retained by existing billing RPCs; not a navigation entry or a grant.
export type SectionKey = (typeof SECTION_ROUTES)[number]["id"] | "servicios.dashboard";

export function sectionsFromLegacyModules(modules: readonly string[], roles: readonly Role[] = []) {
  const sections = SECTION_ROUTES
    .filter((section) => !["servicios.controles_maquinas", "repuestos.historico", "entregas.aprobaciones"].includes(section.id) && section.module !== "mercado" && modules.includes(section.module))
    .map((section) => section.id);
  if (roles.includes("admin") || roles.includes("superadmin")) {
    sections.push("admin.usuarios", "admin.importaciones", "admin.parametros");
  }
  return Array.from(new Set(sections));
}

export type Capability =
  | "administracion:gestionar"
  | "dashboard:ver"
  | "servicios:analizar"
  | "servicios:gestionar"
  | "servicios:ejecutar"
  | "parque:gestionar"
  | "parque:eliminar"
  | "repuestos:gestionar"
  | "datos:exportar";

const ROLE_CAPABILITIES: Record<Role, readonly Capability[]> = {
  superadmin: [
    "administracion:gestionar",
    "dashboard:ver",
    "servicios:analizar",
    "servicios:gestionar",
    "servicios:ejecutar",
    "parque:gestionar",
    "parque:eliminar",
    "repuestos:gestionar",
    "datos:exportar",
  ],
  admin: [
    "administracion:gestionar",
    "dashboard:ver",
    "servicios:analizar",
    "servicios:gestionar",
    "servicios:ejecutar",
    "parque:gestionar",
    "parque:eliminar",
    "repuestos:gestionar",
    "datos:exportar",
  ],
  gerencia: ["dashboard:ver", "servicios:analizar", "datos:exportar"],
  jefatura: [
    "servicios:gestionar",
    "servicios:ejecutar",
    "parque:gestionar",
    "repuestos:gestionar",
    "datos:exportar",
  ],
  operativo: ["servicios:ejecutar"],
};

export function roleHasCapability(roles: readonly Role[], capability: Capability) {
  return roles.some((role) => ROLE_CAPABILITIES[role].includes(capability));
}

export function firstAccessibleRoute(
  moduloAccess: readonly string[],
  roles: readonly Role[],
  isSuperAdmin: boolean,
  sectionAccess: readonly string[] = [],
) {
  if (isSuperAdmin || roles.includes("superadmin")) return "/";
  const effectiveSections = sectionAccess.length ? sectionAccess : sectionsFromLegacyModules(moduloAccess, roles);
  const first = SECTION_ROUTES.find((section) => effectiveSections.includes(section.id)
    && (section.id !== "servicios.ordenes" || roleHasCapability(roles, "servicios:analizar")));
  if (first) return first.route;
  return "/sin-acceso";
}
