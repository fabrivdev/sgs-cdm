import { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { canViewFleet, canSubmitInvoice } from "@/features/fleet/managementModel";
import { useAuth } from "@/hooks/useAuth";
import {
  BriefcaseBusiness,
  CalendarDays,
  ChevronDown,
  ListChecks,
  Users,
  LogOut,
  Wrench,
  Tractor,
  Map,
  Wheat,
  Sprout,
  SprayCan,
  Menu,
  Package,
  Boxes,
  ShoppingCart,
  ChartNoAxesCombined,
  ChartPie,
  Sparkles,
  HandCoins,
  ClipboardList,
  Ship,
  BadgeDollarSign,
  CarFront,
  FileChartColumn,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarFooter,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from "@/components/ui/sidebar";
import { useUnseen } from "@/hooks/useUnseen";
import { NotificationsPanel } from "@/components/NotificationsPanel";
import { cn } from "@/lib/utils";
import { AIAssistant } from "@/components/assistant/AIAssistant";
import { nivelLabel, PANORAMA_ENABLED } from "@/lib/constants";
import { APP_NAME, APP_SHORT_NAME, AppLogo } from "@/components/AppBrand";
import { HelpDrawer } from "@/components/layout/HelpDrawer";
import type { SectionKey } from "@/lib/permissions";

type NavItem = { to: string; label: string; icon: typeof ListChecks; section: SectionKey; end?: boolean; managementOnly?: boolean; adminOnly?: boolean };
type NavGroup = { id?: string; modulo: string; label: string; icon: typeof BriefcaseBusiness; items: NavItem[] };

// Temporary kill switch: preserves the assistant configuration and history for a future re-enable.
const AI_ASSISTANT_ENABLED = false;

const navGroups: NavGroup[] = [
  {
    modulo: "mercado",
    label: "Mercado",
    icon: ChartNoAxesCombined,
    items: [
      { to: "/mercado/tractores", label: "Tractores", icon: Tractor, section: "mercado.tractores" },
      { to: "/mercado/cosechadoras", label: "Cosechadoras", icon: Wheat, section: "mercado.cosechadoras" },
      { to: "/mercado/sembradoras", label: "Sembradoras", icon: Sprout, section: "mercado.sembradoras" },
      { to: "/mercado/pulverizadores", label: "Pulverizadores", icon: SprayCan, section: "mercado.pulverizadores" },
      { to: "/mercado/market-share", label: "Market Share", icon: ChartPie, section: "mercado.market_share" },
    ],
  },
  {
    modulo: "servicios",
    label: "Servicios",
    icon: BriefcaseBusiness,
    items: [
      { to: "/servicios/ventas", label: "Ventas", icon: BadgeDollarSign, section: "servicios.ventas", end: true },
      { to: "/servicios/informe", label: "Informe", icon: FileChartColumn, section: "servicios.ordenes", managementOnly: true },
      { to: "/", label: "Planificador", icon: ListChecks, section: "servicios.planificador", end: true },
      { to: "/trabajos", label: "Trabajos", icon: Wrench, section: "servicios.trabajos" },
      { to: "/calendario", label: "Calendario", icon: CalendarDays, section: "servicios.calendario" },
      { to: "/servicios/ordenes", label: "Órdenes de servicio", icon: ListChecks, section: "servicios.ordenes", managementOnly: true },
      { to: "/servicios/controles-maquinas", label: "Puesta a punto", icon: ClipboardList, section: "servicios.controles_maquinas" },

      { to: "/comisiones", label: "Comisiones", icon: HandCoins, section: "servicios.comisiones", adminOnly: true },
    ],
  },
  {
    modulo: "parque",
    label: "Parque",
    icon: Tractor,
    items: [
      { to: "/parque-ventas", label: "Ventas", icon: BadgeDollarSign, section: "parque.ventas", end: true },
      { to: "/parque-clientes", label: "Clientes", icon: Users, section: "parque.clientes", end: true },
      { to: "/parque-maquinas", label: "Máquinas", icon: Tractor, section: "parque.maquinas", end: true },
      { to: "/parque-mapa", label: "Mapa", icon: Map, section: "parque.maquinas", end: true },
      { to: "/parque-stock", label: "Stock", icon: Package, section: "parque.stock", end: true },
      { to: "/parque-stock-proyectado", label: "Stock proyectado", icon: Boxes, section: "parque.stock_proyectado", end: true },
      { to: "/parque-operaciones", label: "Operaciones", icon: ClipboardList, section: "parque.operaciones", end: true },
      { to: "/parque-importaciones", label: "Importaciones", icon: Ship, section: "parque.importaciones", end: true },
    ],
  },
  {
    modulo: "entregas",
    label: "Entregas",
    icon: ClipboardList,
    items: [{ to: "/entregas", label: "Aprobaciones", icon: ClipboardList, section: "entregas.aprobaciones" }],
  },
  {
    modulo: "repuestos",
    label: "Repuestos",
    icon: Package,
    items: [
      { to: "/repuestos/ventas", label: "Ventas", icon: BadgeDollarSign, section: "repuestos.ventas", end: true },
      { to: "/repuestos/historico", label: "Histórico", icon: ChartNoAxesCombined, section: "repuestos.historico" },
      { to: "/repuestos", label: "Catálogo y Stock", icon: Package, section: "repuestos.stock", end: true },
      { to: "/repuestos/analisis", label: "Análisis", icon: ChartNoAxesCombined, section: "repuestos.analisis", end: true },
      { to: "/repuestos/compras", label: "Compras", icon: ShoppingCart, section: "repuestos.compras", end: true },
      { to: "/repuestos/sugerencias", label: "Sugerencia de compra", icon: Sparkles, section: "repuestos.sugerencias", end: true },
    ],
  },
];

/**
 * Un grupo de modulo en el sidebar. Se comporta como acordeon (un solo
 * grupo abierto a la vez, controlado por el padre) cuando el sidebar esta
 * expandido; en modo rail de iconos el acordeon se ignora (siempre muestra
 * los iconos, ya que el label/trigger queda invisible por el primitivo).
 */
function ModuloNavGroup({
  group,
  open,
  onOpenChange,
  isItemActive,
}: {
  group: NavGroup;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isItemActive: (it: NavItem) => boolean;
}) {
  const { state } = useSidebar();
  const iconRail = state === "collapsed";
  const effectiveOpen = !iconRail && open;
  const groupActive = group.items.some(isItemActive);
  const GroupIcon = group.icon;

  return (
    <Collapsible open={effectiveOpen} onOpenChange={onOpenChange}>
      <SidebarGroup className="p-0">
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className={cn(
              "group/module mx-2 flex h-10 w-[calc(100%-1rem)] items-center gap-2.5 rounded-lg px-2.5 text-left outline-none transition-[background-color,color,box-shadow,transform] duration-150 ease-spring hover:bg-sidebar-accent/80 active:scale-[0.985] focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-offset-2",
              groupActive && "bg-sidebar-accent/70 text-sidebar-accent-foreground shadow-[inset_0_0_0_1px_hsl(var(--sidebar-border)/0.55)]",
              "group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:h-10 group-data-[collapsible=icon]:w-10 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:rounded-lg group-data-[collapsible=icon]:px-0",
            )}
            aria-label={group.label}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/[0.08] text-primary transition-[transform,background-color] duration-150 group-hover/module:bg-primary/[0.12]">
              <GroupIcon className="h-[18px] w-[18px]" />
            </span>
            <span className="sidebar-label-anim min-w-0 flex-1 truncate text-[13px] font-semibold group-data-[collapsible=icon]:hidden">{group.label}</span>
            <ChevronDown
              className={cn(
                "sidebar-label-anim h-4 w-4 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden",
                open && "rotate-180",
              )}
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down">
          <SidebarGroupContent className="relative mx-4 mb-1 ml-10 border-l border-primary/20 pb-1 pl-2.5 pt-0.5 group-data-[collapsible=icon]:hidden">
            <SidebarMenu className="gap-0.5">
              {group.items.map((it) => (
                <SidebarMenuItem key={it.to}>
                  <SidebarMenuButton
                    asChild
                    isActive={isItemActive(it)}
                    tooltip={it.label}
                    className="h-9 rounded-md px-2 text-[13px] transition-[background-color,color] duration-150 data-[active=true]:bg-primary/[0.10] data-[active=true]:font-semibold data-[active=true]:text-primary data-[active=true]:hover:bg-primary/[0.14]"
                  >
                    <NavLink to={it.to} end={it.end as boolean | undefined} className="group/nav">
                      <it.icon className="transition-transform duration-200 group-hover/nav:scale-110" />
                      <span className="sidebar-label-anim group-data-[collapsible=icon]:hidden">{it.label}</span>
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

export function AppLayout({ children, preview }: { children?: React.ReactNode; preview?: { modulo: string; profileName: string; levelLabel: string } }) {
  const { user, profile, isAdmin, isGerencia, hasModuloAccess, hasSectionAccess, can, signOut, roles, moduloAccess } = useAuth();
  const showPanorama = PANORAMA_ENABLED && !preview && (isAdmin || isGerencia);
  const unseen = useUnseen();
  const location = useLocation();
  const navigate = useNavigate();

  // Un grupo solo aparece si el usuario tiene acceso a ese modulo; las vistas
  // ejecutivas exigen ademas la capacidad correspondiente.
  const fleetManager = canViewFleet(roles, hasSectionAccess("servicios.flota"));
  const fleetItems: NavItem[] = fleetManager ? [
    {to:"/servicios/flota",label:"Vehículos",icon:CarFront,section:"servicios.flota",end:true},
    {to:"/servicios/flota/combustible",label:"Combustible",icon:BadgeDollarSign,section:"servicios.flota"},
    {to:"/servicios/flota/mantenimientos",label:"Mantenimiento",icon:Wrench,section:"servicios.flota"},
    ...(canSubmitInvoice(roles, hasSectionAccess("servicios.flota")) ? [{to:"/servicios/flota/cargar-factura",label:"Cargar factura",icon:ClipboardList,section:"servicios.flota" as const}] : []),
  ] : canSubmitInvoice(roles, hasSectionAccess("servicios.flota")) ? [{to:"/servicios/flota",label:"Cargar factura",icon:ClipboardList,section:"servicios.flota"}] : [];
  const visibleGroups = [...navGroups, {id:"flota",modulo:"servicios",label:"Flota",icon:CarFront,items:fleetItems}]
    .filter((group) => preview ? group.modulo === preview.modulo : group.modulo === "entregas"
      ? hasSectionAccess("entregas.aprobaciones") : hasModuloAccess(group.modulo))
    .map((group) => ({
      ...group,
      items: preview ? group.items : group.items.filter((it) => hasSectionAccess(it.section) && !(it.managementOnly && !can("servicios:analizar")) && !(it.adminOnly && !isAdmin)),
    }))
    .filter((group) => group.items.length > 0);

  const isItemActive = (it: { to: string; end?: boolean }) =>
    it.end ? location.pathname === it.to : location.pathname.startsWith(it.to);

  // Acordeon: un solo grupo de modulo abierto a la vez. Se sincroniza con la
  // ruta activa para que al navegar se abra el grupo correspondiente.
  const [openModulo, setOpenModulo] = useState<string | null>(visibleGroups[0]?.id ?? visibleGroups[0]?.modulo ?? null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    const activeGroup = visibleGroups.find((group) => group.items.some(isItemActive));
    if (activeGroup) setOpenModulo(activeGroup.id ?? activeGroup.modulo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  const profileName = preview?.profileName ?? profile?.nombre ?? "-";
  const initials = profileName
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const nivelActual = preview?.levelLabel ?? nivelLabel(roles[0], moduloAccess);

  // El sidebar de escritorio se despliega solo al acercar el puntero (o el
  // foco de teclado) y se retrae al salir. No hay boton de colapsar.
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleSidebar = useCallback((open: boolean) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setSidebarOpen(open), open ? 90 : 250);
  }, []);
  useEffect(() => () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); }, []);

  return (
    <SidebarProvider open={sidebarOpen} onOpenChange={setSidebarOpen} data-hover-sidebar="">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-background focus:px-3 focus:py-2 focus:text-[13px] focus:font-medium focus:shadow-md focus:ring-2 focus:ring-primary"
      >
        Ir al contenido principal
      </a>

      {/* Sidebar desktop: rail de iconos que se expande al pasar el puntero. */}
      <Sidebar
        collapsible="icon"
        className="z-50 hidden md:flex"
        onMouseEnter={() => scheduleSidebar(true)}
        onMouseLeave={() => scheduleSidebar(false)}
        onFocusCapture={() => scheduleSidebar(true)}
        onBlurCapture={() => scheduleSidebar(false)}
      >
        <SidebarHeader className="h-12 justify-center border-b border-sidebar-border/70 p-2 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-2">
          <div className="flex h-full w-full items-center gap-2.5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0">
            <AppLogo className="h-8 w-8 rounded-lg transition-transform duration-300 ease-spring group-hover/sidebar-wrapper:scale-[1.02]" />
            <div className="sidebar-label-anim min-w-0 group-data-[collapsible=icon]:hidden">
              <div className="truncate text-[13px] font-bold leading-tight">{APP_SHORT_NAME}</div>
              <div className="whitespace-nowrap text-[10px] tracking-[-0.01em] text-muted-foreground">{APP_NAME}</div>
            </div>
          </div>
        </SidebarHeader>

        <SidebarContent className="gap-1 px-1 py-3">
          {showPanorama && <SidebarGroup className="p-0">
            <SidebarMenu className="px-2">
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={location.pathname === '/panorama'} tooltip="Panorama" className="h-10 rounded-lg px-2 text-[13px] data-[active=true]:bg-primary/10 data-[active=true]:text-primary">
                  <NavLink to="/panorama"><Sparkles className="h-[18px] w-[18px]" /><span className="sidebar-label-anim group-data-[collapsible=icon]:hidden">Panorama</span></NavLink>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>}
          <div className="px-4 pb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground group-data-[collapsible=icon]:hidden">
            Módulos
          </div>
          {visibleGroups.map((group) => (
            <ModuloNavGroup
              key={group.id ?? group.modulo}
              group={group}
              open={openModulo === (group.id ?? group.modulo)}
              onOpenChange={(isOpen) => setOpenModulo(isOpen ? (group.id ?? group.modulo) : null)}
              isItemActive={isItemActive}
            />
          ))}
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border/70 px-5 py-4 group-data-[collapsible=icon]:hidden" />
      </Sidebar>

      <SidebarInset className="min-h-screen min-w-0 overflow-x-hidden bg-background">
        {/* Top header */}
        <header className="sticky top-0 z-40 flex h-[56px] shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-card px-3 md:h-12 md:px-4">
          <div className="flex min-w-0 items-center gap-1 md:gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-[44px] w-[44px] shrink-0 md:hidden [&_svg]:size-[20px]"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú de módulos"
              aria-expanded={mobileMenuOpen}
              aria-haspopup="dialog"
            >
              <Menu aria-hidden="true" />
            </Button>
            <div className="flex shrink-0 items-center gap-2 md:hidden">
              <AppLogo className="h-[28px] w-[28px]" />
              <span className="whitespace-nowrap text-[15px] font-semibold tracking-tight">{APP_SHORT_NAME} <span className="text-primary">CDM</span></span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-0 md:gap-2">
            <NotificationsPanel count={unseen} />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-[44px] w-[44px] gap-2 p-0 md:h-9 md:w-auto md:px-2" aria-label="Abrir menú de cuenta">
                  <div className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-full bg-primary text-[12px] font-semibold text-primary-foreground md:h-7 md:w-7 md:text-[11px]">
                    {initials}
                  </div>
                  <div className="hidden flex-col items-start text-left leading-tight md:flex">
                    <span className="text-[12px] font-medium">{profileName}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {nivelActual}
                      {profile?.sucursal ? ` · ${profile.sucursal}` : ""}
                    </span>
                  </div>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="flex flex-col">
                    <span className="text-[13px] font-medium">{profileName}</span>
                    <span className="text-[11px] font-normal text-muted-foreground">
                      {nivelActual}
                      {profile?.sucursal ? ` · ${profile.sucursal}` : ""}
                    </span>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {isAdmin && ["admin.usuarios", "admin.importaciones", "admin.parametros"].some(hasSectionAccess) && (
                  <DropdownMenuItem onClick={() => navigate("/admin")}>
                    <Users className="mr-2 h-4 w-4" />
                    Administración
                  </DropdownMenuItem>
                )}
                {showPanorama && <DropdownMenuItem onClick={() => navigate('/panorama')}>
                  <ChartNoAxesCombined className="mr-2 h-4 w-4" />
                  Panorama
                </DropdownMenuItem>}
                <DropdownMenuItem onClick={preview ? undefined : signOut}>
                  <LogOut className="mr-2 h-4 w-4" />
                  Cerrar sesión
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main id="main-content" className={showPanorama && location.pathname === '/panorama' ? 'min-w-0 pb-0' : 'min-w-0 pb-6'}>
          <div key={location.pathname} className="min-w-0 app-page-enter">{children ?? <Outlet />}</div>
        </main>

        {AI_ASSISTANT_ENABLED && <AIAssistant />}
        <HelpDrawer open={helpOpen} onOpenChange={setHelpOpen} />

        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetContent side="left" className="w-[min(88vw,340px)] overflow-y-auto p-0 md:hidden">
            <SheetHeader className="border-b px-5 py-5 text-left">
              <div className="flex items-center gap-3 pr-8">
                <AppLogo className="h-10 w-10 rounded-xl" />
                <div className="min-w-0">
                  <SheetTitle className="text-[14px]">{APP_SHORT_NAME}</SheetTitle>
                  <SheetDescription className="truncate text-[12px]">{APP_NAME}</SheetDescription>
                </div>
              </div>
            </SheetHeader>

            <nav className="space-y-5 px-3 py-5" aria-label="Módulos y secciones">
              {visibleGroups.map((group) => {
                const GroupIcon = group.icon;
                return (
                  <section key={group.id ?? group.modulo}>
                    <div className="mb-1.5 flex items-center gap-2 px-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                      <GroupIcon className="h-4 w-4 text-primary" />
                      {group.label}
                    </div>
                    <div className="space-y-1">
                      {group.items.map((item) => {
                        const active = isItemActive(item);
                        const ItemIcon = item.icon;
                        return (
                          <button
                            key={item.to}
                            type="button"
                            onClick={() => {
                              navigate(item.to);
                              setMobileMenuOpen(false);
                            }}
                            className={cn(
                              "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-medium transition-colors",
                              active
                                ? "bg-primary/10 text-primary"
                                : "text-foreground hover:bg-accent hover:text-accent-foreground",
                            )}
                          >
                            <span className={cn(
                              "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                              active ? "bg-primary/15" : "bg-muted",
                            )}>
                              <ItemIcon className="h-4 w-4" />
                            </span>
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </nav>
          </SheetContent>
        </Sheet>
      </SidebarInset>
    </SidebarProvider>
  );
}
