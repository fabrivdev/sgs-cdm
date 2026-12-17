import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import { PANORAMA_ENABLED } from "@/lib/constants";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AppLayout } from "@/components/AppLayout";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AssistantPageProvider } from "@/contexts/AssistantPageContext";
import { LoadingScreen } from "@/components/LoadingScreen";
import { OfflineExperience } from "@/components/offline/OfflineExperience";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
const Auth = lazy(() => import("./pages/Auth"));
const MercadoTractores = lazy(() => import("./features/mercado/Tractores"));
const MarketShare = lazy(() => import("./features/mercado/MarketShare"));
const Planificador = lazy(() => import("./pages/Planificador"));
const Calendario = lazy(() => import("./pages/Calendario"));
const OrdenesServicio = lazy(() => import("./pages/OrdenesServicio"));
const ServiceReport = lazy(() => import("./pages/ServiceReport"));
const MachineChecks = lazy(() => import("./pages/MachineChecks"));
const Flota = lazy(() => import("./pages/FleetWorkspace"));
const FlotaPreview = import.meta.env.DEV ? lazy(() => import("./pages/FlotaPreview")) : null;
const Ventas = lazy(() => import("./pages/Ventas"));
const Comisiones = lazy(() => import("./pages/Comisiones"));
const ParqueClientes = lazy(() => import("./pages/ParqueClientes"));
const ParqueMapa = lazy(() => import("./pages/ParqueMapa"));
const StockProyectado = lazy(() => import("./pages/StockProyectado"));
const MaquinariaOperaciones = lazy(() => import("./pages/MaquinariaOperaciones"));
const MisPendientesEntrega = lazy(() => import("./pages/MisPendientesEntrega"));
const MaquinariaEntregas = lazy(() => import("./pages/MaquinariaEntregas"));
const Trabajos = lazy(() => import("./pages/Trabajos"));
const Repuestos = lazy(() => import("./pages/Repuestos"));
const RepuestosAnalisis = lazy(() => import("./pages/RepuestosAnalisis"));
const RepuestosHistorico = lazy(() => import("./pages/RepuestosHistorico"));
const RepuestosCompras = lazy(() => import("./pages/RepuestosCompras"));
const RepuestosSugerencias = lazy(() => import("./pages/RepuestosSugerencias"));
const Admin = lazy(() => import("./pages/Admin"));
const NotFound = lazy(() => import("./pages/NotFound"));
const SinAcceso = lazy(() => import("./pages/SinAcceso"));

const CampiPanorama = lazy(() => import("./pages/CampiPanorama"));

const queryClient = new QueryClient();

function OfflineGuard() {
  const online = useOnlineStatus();
  const previewOffline = import.meta.env.DEV && new URLSearchParams(window.location.search).has("offline-preview");
  return online && !previewOffline ? null : <OfflineExperience />;
}

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <OfflineGuard />
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <AuthProvider>
            <Suspense fallback={<LoadingScreen />}>
            <Routes>
              <Route path="/auth" element={<Auth />} />
              {FlotaPreview && <Route path="/preview/flota" element={<FlotaPreview />} />}
              <Route
                element={
                  <ProtectedRoute>
                    <AssistantPageProvider>
                      <AppLayout />
                    </AssistantPageProvider>
                  </ProtectedRoute>
                }
              >
                <Route path="/" element={<ProtectedRoute requireModulo="servicios" requireSection="servicios.planificador"><Planificador /></ProtectedRoute>} />
                <Route path="/mercado/tractores/:vista?" element={<ProtectedRoute requireModulo="mercado" requireSection="mercado.tractores"><MercadoTractores /></ProtectedRoute>} />
                <Route path="/mercado/cosechadoras/:vista?" element={<ProtectedRoute requireModulo="mercado" requireSection="mercado.cosechadoras"><MercadoTractores family="cosechadoras" /></ProtectedRoute>} />
                <Route path="/mercado/sembradoras/:vista?" element={<ProtectedRoute requireModulo="mercado" requireSection="mercado.sembradoras"><MercadoTractores family="sembradoras" /></ProtectedRoute>} />
                <Route path="/mercado/pulverizadores/:vista?" element={<ProtectedRoute requireModulo="mercado" requireSection="mercado.pulverizadores"><MercadoTractores family="pulverizadores" /></ProtectedRoute>} />
                <Route path="/mercado/market-share/:vista?" element={<ProtectedRoute requireModulo="mercado" requireSection="mercado.market_share"><MarketShare /></ProtectedRoute>} />
                <Route path="/trabajos" element={<ProtectedRoute requireModulo="servicios" requireSection="servicios.trabajos"><Trabajos /></ProtectedRoute>} />
                <Route path="/mis-pendientes-entrega" element={<MisPendientesEntrega />} />
                <Route path="/calendario" element={<ProtectedRoute requireModulo="servicios" requireSection="servicios.calendario"><Calendario /></ProtectedRoute>} />
                <Route path="/repuestos/historico" element={<ProtectedRoute requireModulo="repuestos" requireSection="repuestos.historico"><RepuestosHistorico /></ProtectedRoute>} />
                <Route path="/servicios/controles-maquinas" element={<ProtectedRoute requireModulo="servicios" requireSection="servicios.controles_maquinas"><MachineChecks /></ProtectedRoute>} />
                <Route path="/servicios/ventas" element={<ProtectedRoute requireModulo="servicios" requireSection="servicios.ventas"><Ventas area="servicios" /></ProtectedRoute>} />
                <Route path="/servicios/informe" element={<ProtectedRoute requireRoles={["admin", "gerencia"]} requireModulo="servicios" requireSection="servicios.ordenes"><ServiceReport /></ProtectedRoute>} />
                <Route
                  path="/servicios/ordenes"
                  element={
                    <ProtectedRoute requireRoles={["admin", "gerencia"]} requireModulo="servicios" requireSection="servicios.ordenes">
                      <OrdenesServicio />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/servicios/flota/*"
                  element={<ProtectedRoute requireModulo="servicios" requireSection="servicios.flota"><Flota /></ProtectedRoute>}
                />
                <Route
                  path="/dashboard"
                  element={<ProtectedRoute requireRoles={["admin", "gerencia"]} requireModulo="servicios" requireSection="servicios.ordenes"><Navigate to="/servicios/ordenes" replace /></ProtectedRoute>}
                />
                <Route
                  path="/comisiones"
                  element={
                    <ProtectedRoute requireRoles={["admin"]} requireModulo="servicios" requireSection="servicios.comisiones">
                      <Comisiones />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/parque-ventas"
                  element={
                    <ProtectedRoute requireModulo="parque" requireSection="parque.ventas">
                      <Ventas area="maquinas" />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/parque-clientes"
                  element={
                    <ProtectedRoute requireModulo="parque" requireSection="parque.clientes">
                      <ParqueClientes />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/parque-maquinas"
                  element={
                    <ProtectedRoute requireModulo="parque" requireSection="parque.maquinas">
                      <ParqueClientes />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/parque-mapa"
                  element={
                    <ProtectedRoute requireModulo="parque" requireSection="parque.maquinas">
                      <ParqueMapa />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/parque-stock"
                  element={
                    <ProtectedRoute requireModulo="parque" requireSection="parque.stock">
                      <ParqueClientes />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/parque-stock-proyectado"
                  element={
                    <ProtectedRoute requireModulo="parque" requireSection="parque.stock_proyectado">
                      <StockProyectado />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/parque-operaciones"
                  element={
                    <ProtectedRoute requireModulo="parque" requireSection="parque.operaciones">
                      <MaquinariaOperaciones />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/entregas"
                  element={<ProtectedRoute requireSection="entregas.aprobaciones"><MaquinariaEntregas /></ProtectedRoute>}
                />
                <Route
                  path="/parque-importaciones"
                  element={
                    <ProtectedRoute requireModulo="parque" requireSection="parque.importaciones">
                      <MaquinariaOperaciones />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/repuestos/ventas"
                  element={
                    <ProtectedRoute requireModulo="repuestos" requireSection="repuestos.ventas">
                      <Ventas area="repuestos" />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/repuestos"
                  element={
                    <ProtectedRoute requireModulo="repuestos" requireSection="repuestos.stock">
                      <Repuestos />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/repuestos/analisis"
                  element={
                    <ProtectedRoute requireModulo="repuestos" requireSection="repuestos.analisis">
                      <RepuestosAnalisis />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/repuestos/compras"
                  element={
                    <ProtectedRoute requireModulo="repuestos" requireSection="repuestos.compras">
                      <RepuestosCompras />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute requireRoles={["admin"]} requireAnySections={["admin.usuarios", "admin.importaciones", "admin.parametros"]}>
                      <Admin />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/repuestos/sugerencias"
                  element={
                    <ProtectedRoute requireModulo="repuestos" requireSection="repuestos.sugerencias">
                      <RepuestosSugerencias />
                    </ProtectedRoute>
                  }
                />
                <Route path="/sin-acceso" element={<SinAcceso />} />
                <Route
                  path="/panorama"
                  element={PANORAMA_ENABLED
                    ? <ProtectedRoute requireRoles={["admin", "gerencia"]}><CampiPanorama /></ProtectedRoute>
                    : <Navigate to="/" replace />}
                />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
            </Suspense>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
