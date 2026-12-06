import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  BarChart3,
  Boxes,
  ClipboardPlus,
  FileSpreadsheet,
  LogOut,
  PackageCheck,
  Settings,
  SlidersHorizontal,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { AjustesScreen } from './components/AjustesScreen';
import { ConfiguracionScreen } from './components/ConfiguracionScreen';
import { ConsumiblesScreen } from './components/ConsumiblesScreen';
import { DashboardScreen } from './components/DashboardScreen';
import { InformesScreen } from './components/InformesScreen';
import { InventarioPTScreen } from './components/InventarioPTScreen';
import { LoginScreen } from './components/LoginScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ParadasScreen } from './components/ParadasScreen';
import { ProduccionScreen } from './components/ProduccionScreen';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SupabaseStatusBanner } from './components/SupabaseStatusBanner';
import {
  fetchAllCatalogs,
  fetchCompanyProfile,
  fetchMostrarCostosConsumibles,
  normalizeUserRole,
  setMostrarCostosConsumibles as persistMostrarCostosConsumibles,
  verifyActiveSession,
} from './lib/dataService';
import {
  getDisplayCompanyProfile,
  getIsSupabaseConfigured,
  subscribeSupabaseConfig,
  type CompanyProfile,
} from './lib/supabase';
import { applyAndPersistTheme, readStoredTheme } from './lib/themes';
import type {
  AppScreen,
  CatalogosState,
  ThemeId,
  UserRole,
  UserSession,
} from './types/database';

const SESSION_STORAGE_KEY = 'empaque_oee_session';

const EMPTY_CATALOGOS: CatalogosState = {
  lineas: [],
  equipos: [],
  turnos: [],
  personal: [],
  productos: [],
  materiales: [],
  causasParada: [],
  consumibles: [],
  zonasAlmacen: [],
};

const NAV_ITEMS: {
  id: AppScreen;
  label: string;
  shortLabel: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'dashboard',
    label: 'Indicadores',
    shortLabel: 'Indicadores',
    title: 'Dashboard / Indicadores Diarios',
    icon: BarChart3,
  },
  {
    id: 'produccion',
    label: 'Producción',
    shortLabel: 'Producción',
    title: 'Registro de Producción',
    icon: ClipboardPlus,
  },
  {
    id: 'paradas',
    label: 'Paradas',
    shortLabel: 'Paradas',
    title: 'Control de Paradas y Fallas',
    icon: AlertOctagon,
  },
  {
    id: 'consumibles',
    label: 'Consumibles',
    shortLabel: 'Consumibles',
    title: 'Consumibles y Repuestos por Máquina',
    icon: Wrench,
  },
  {
    id: 'inventario',
    label: 'Inventario PT',
    shortLabel: 'Inventario',
    title: 'Inventario en Piso, Paletas y Despachos (PT)',
    icon: Boxes,
  },
  {
    id: 'informes',
    label: 'Informes',
    shortLabel: 'Informes',
    title: 'Consultas e Informes',
    icon: FileSpreadsheet,
  },
  {
    id: 'configuracion',
    label: 'Parámetros',
    shortLabel: 'Parám.',
    title: 'Configuración de Parámetros',
    icon: Settings,
  },
  {
    id: 'ajustes',
    label: 'Ajustes',
    shortLabel: 'Ajustes',
    title: 'Ajustes del Sistema y Apariencia',
    icon: SlidersHorizontal,
  },
];

const ALLOWED_SCREENS_BY_ROLE: Record<UserRole, AppScreen[]> = {
  Administrador: [
    'dashboard',
    'produccion',
    'paradas',
    'consumibles',
    'inventario',
    'informes',
    'configuracion',
    'ajustes',
  ],
  'Analista Técnico': [
    'dashboard',
    'produccion',
    'paradas',
    'consumibles',
    'inventario',
    'informes',
    'ajustes',
  ],
  Operador: ['paradas', 'consumibles', 'dashboard', 'ajustes'],
  Lector: ['dashboard', 'inventario', 'informes', 'ajustes'],
};

function getDefaultScreenForRole(role: UserRole): AppScreen {
  return role === 'Operador' ? 'paradas' : 'dashboard';
}

function readStoredSession(): UserSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (typeof parsed.id !== 'string' && typeof parsed.id !== 'number') ||
      typeof parsed.usuario !== 'string' ||
      typeof parsed.nombre_completo !== 'string'
    ) {
      return null;
    }
    return {
      id: parsed.id,
      usuario: parsed.usuario,
      nombre_completo: parsed.nombre_completo,
      rol: normalizeUserRole(
        typeof parsed.rol === 'string' ? parsed.rol : ''
      ),
      linea_asignada:
        typeof parsed.linea_asignada === 'string' && parsed.linea_asignada.trim()
          ? parsed.linea_asignada
          : 'Todas',
    };
  } catch {
    return null;
  }
}

function persistSession(session: UserSession | null) {
  try {
    if (!session) {
      window.localStorage.removeItem(SESSION_STORAGE_KEY);
      return;
    }
    const safeSession: UserSession = {
      id: session.id,
      usuario: session.usuario,
      nombre_completo: session.nombre_completo,
      rol: session.rol,
      linea_asignada: session.linea_asignada || 'Todas',
    };
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(safeSession));
  } catch {
    // Ignorar errores de almacenamiento en modo privado
  }
}

export default function App() {
  const [session, setSession] = useState<UserSession | null>(() =>
    readStoredSession()
  );
  const [screen, setScreen] = useState<AppScreen>(() => {
    const initial = readStoredSession();
    return initial ? getDefaultScreenForRole(initial.rol) : 'dashboard';
  });
  const [themeId, setThemeId] = useState<ThemeId>(() => {
    const initial = readStoredSession();
    return readStoredTheme(initial?.id);
  });

  const [catalogos, setCatalogos] = useState<CatalogosState>(EMPTY_CATALOGOS);
  const [mostrarCostosConsumibles, setMostrarCostosConsumibles] =
    useState<boolean>(false);
  const [loadingCatalogs, setLoadingCatalogs] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile>(() =>
    getDisplayCompanyProfile()
  );

  useEffect(() => {
    setCompanyProfile(getDisplayCompanyProfile());
    return subscribeSupabaseConfig(() => {
      setCompanyProfile(getDisplayCompanyProfile());
    });
  }, []);

  useEffect(() => {
    applyAndPersistTheme(themeId, session?.id);
  }, [themeId, session?.id]);

  const handleSelectTheme = (nextTheme: ThemeId) => {
    setThemeId(nextTheme);
    applyAndPersistTheme(nextTheme, session?.id);
  };

  const refreshActiveSession = useCallback(async () => {
    const current = readStoredSession();
    if (!current || !getIsSupabaseConfigured()) return;
    try {
      const verified = await verifyActiveSession(current.id);
      if (!verified) {
        persistSession(null);
        setSession(null);
        return;
      }
      persistSession(verified);
      setSession(verified);
      setScreen((prev) => {
        const allowed = ALLOWED_SCREENS_BY_ROLE[verified.rol];
        return allowed.includes(prev) ? prev : getDefaultScreenForRole(verified.rol);
      });
    } catch {
      // Conservar sesión local si falla temporalmente la red
    }
  }, []);

  useEffect(() => {
    refreshActiveSession();
  }, [refreshActiveSession]);

  const syncAllData = useCallback(async () => {
    if (!getIsSupabaseConfigured()) return;
    setLoadingCatalogs(true);
    setCatalogError(null);
    try {
      const [data, costEnabled] = await Promise.all([
        fetchAllCatalogs(),
        fetchMostrarCostosConsumibles(),
        fetchCompanyProfile(),
      ]);
      setCatalogos(data);
      setMostrarCostosConsumibles(costEnabled);
      setCompanyProfile(getDisplayCompanyProfile());
      setLastSyncedAt(new Date().toISOString());
    } catch (err) {
      setCatalogError(
        err instanceof Error
          ? err.message
          : 'Error al sincronizar catálogos de Supabase.'
      );
    } finally {
      setLoadingCatalogs(false);
    }
  }, []);

  useEffect(() => {
    if (session) {
      syncAllData();
    }
  }, [session, syncAllData]);

  const handleToggleCostosConsumibles = async (nextValue: boolean) => {
    const saved = await persistMostrarCostosConsumibles(nextValue);
    setMostrarCostosConsumibles(saved);
    await syncAllData();
  };

  const handleLoginSuccess = (newSession: UserSession) => {
    persistSession(newSession);
    setSession(newSession);
    setScreen(getDefaultScreenForRole(newSession.rol));
    const userTheme = readStoredTheme(newSession.id);
    setThemeId(userTheme);
    applyAndPersistTheme(userTheme, newSession.id);
    void syncAllData();
  };

  const handleLogout = () => {
    if (getIsSupabaseConfigured()) {
      void Promise.all([
        fetchAllCatalogs(),
        fetchMostrarCostosConsumibles(),
      ]).catch(() => {
        // Ignorar errores de red al cerrar sesión
      });
    }
    persistSession(null);
    setSession(null);
    setCatalogos(EMPTY_CATALOGOS);
    setMostrarCostosConsumibles(false);
    setLastSyncedAt(null);
    setCatalogError(null);
  };

  const handleDatabaseChanged = useCallback(() => {
    setCompanyProfile(getDisplayCompanyProfile());
    persistSession(null);
    setSession(null);
    setCatalogos(EMPTY_CATALOGOS);
    setMostrarCostosConsumibles(false);
    setLastSyncedAt(null);
    setCatalogError(null);
  }, []);

  const allowedScreens = useMemo<AppScreen[]>(() => {
    if (!session) return [];
    return ALLOWED_SCREENS_BY_ROLE[session.rol] || ['dashboard'];
  }, [session]);

  const allowedNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => allowedScreens.includes(item.id)),
    [allowedScreens]
  );

  const effectiveScreen: AppScreen = useMemo(() => {
    if (!session) return 'dashboard';
    return allowedScreens.includes(screen)
      ? screen
      : getDefaultScreenForRole(session.rol);
  }, [session, allowedScreens, screen]);

  const navigateTo = (target: AppScreen) => {
    if (!allowedScreens.includes(target)) return;
    setScreen(target);
  };

  if (!session) {
    return (
      <>
        <LoginScreen
          onLoginSuccess={handleLoginSuccess}
          onDatabaseChanged={handleDatabaseChanged}
        />
        <OfflineIndicator />
      </>
    );
  }

  const activeNav =
    allowedNavItems.find((item) => item.id === effectiveScreen) ||
    allowedNavItems[0] ||
    NAV_ITEMS[0];

  const mobileGridClass =
    allowedNavItems.length === 2
      ? 'grid-cols-2'
      : allowedNavItems.length === 3
        ? 'grid-cols-3'
        : allowedNavItems.length === 4
          ? 'grid-cols-4'
          : allowedNavItems.length === 5
            ? 'grid-cols-5'
            : null;

  return (
    <div className="theme-shell min-h-screen flex flex-col md:flex-row">
      {/* Sidebar Desktop (sin barra de desplazamiento visible) */}
      <aside className="theme-sidebar hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r z-30">
        <div className="flex min-h-16 items-center gap-2.5 border-b border-slate-200/20 px-4 py-2.5 shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white shrink-0">
            <PackageCheck className="h-5 w-5 text-blue-400" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="block font-display text-sm font-bold tracking-tight truncate leading-tight">
              {companyProfile.nombreEmpresa}
            </span>
            <span className="mt-0.5 block text-[10px] opacity-75 truncate leading-tight">
              {companyProfile.descripcionEmpresa || 'Control Empaque OEE'}
            </span>
          </div>
        </div>

        <nav
          aria-label="Menú principal"
          className="flex-1 space-y-1 p-3 overflow-y-auto scrollbar-none"
        >
          {allowedNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = effectiveScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex w-full min-h-[44px] items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  isActive ? 'theme-nav-active' : 'theme-nav-inactive'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-white' : 'opacity-75'
                  }`}
                />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200/20 p-3 space-y-2 shrink-0">
          <div className="rounded-lg bg-black/5 px-3 py-2.5 border border-slate-200/20">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <UserCheck className="h-4 w-4 text-blue-500 shrink-0" />
              <span className="truncate">{session.nombre_completo}</span>
            </div>
            <div className="mt-1 text-[11px] opacity-75 truncate">
              {session.rol}
              {session.linea_asignada && session.linea_asignada !== 'Todas'
                ? ` · ${session.linea_asignada}`
                : ''}
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-lg border border-red-300/60 bg-red-600/10 px-3 py-2 text-xs font-semibold text-red-500 hover:bg-red-600/20 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Cerrar Sesión</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        {/* Top Bar (Mobile + Desktop) */}
        <header className="sticky top-0 z-20 flex h-14 md:h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs md:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white md:hidden shrink-0">
              <PackageCheck className="h-4 w-4 text-blue-400" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-sm font-bold text-slate-900 truncate md:text-lg leading-tight">
                {activeNav.title}
              </h1>
              <p className="text-[11px] text-slate-500 truncate md:hidden">
                {session.nombre_completo} · {session.rol}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Cerrar Sesión"
              title="Cerrar Sesión"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50 md:hidden"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Viewport principal */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 pb-24 md:px-6 md:py-6 md:pb-8">
          <SupabaseStatusBanner
            errorMessage={catalogError}
            onRetry={syncAllData}
          />

          {effectiveScreen === 'dashboard' &&
            allowedScreens.includes('dashboard') && (
              <DashboardScreen
                catalogos={catalogos}
                canRegisterProduction={allowedScreens.includes('produccion')}
                canManageDowntime={allowedScreens.includes('paradas')}
                onNavigateToProduction={() => navigateTo('produccion')}
                onNavigateToDowntime={() => navigateTo('paradas')}
              />
            )}

          {effectiveScreen === 'produccion' &&
            allowedScreens.includes('produccion') && (
              <ProduccionScreen
                catalogos={catalogos}
                userSession={session}
                onSaved={syncAllData}
              />
            )}

          {effectiveScreen === 'paradas' &&
            allowedScreens.includes('paradas') && (
              <ParadasScreen
                catalogos={catalogos}
                onCatalogRefresh={syncAllData}
                userSession={session}
              />
            )}

          {effectiveScreen === 'consumibles' &&
            allowedScreens.includes('consumibles') && (
              <ConsumiblesScreen
                catalogos={catalogos}
                userSession={session}
                mostrarCostosConsumibles={mostrarCostosConsumibles}
                onDataChanged={syncAllData}
              />
            )}

          {effectiveScreen === 'inventario' &&
            allowedScreens.includes('inventario') && (
              <InventarioPTScreen
                catalogos={catalogos}
                userSession={session}
                onDataChanged={syncAllData}
              />
            )}

          {effectiveScreen === 'informes' &&
            allowedScreens.includes('informes') && (
              <InformesScreen
                catalogos={catalogos}
                userSession={session}
                mostrarCostosConsumibles={mostrarCostosConsumibles}
              />
            )}

          {effectiveScreen === 'configuracion' &&
            allowedScreens.includes('configuracion') && (
              <ConfiguracionScreen
                catalogos={catalogos}
                onRefresh={syncAllData}
                userSession={session}
                onSessionRefresh={refreshActiveSession}
                mostrarCostosConsumibles={mostrarCostosConsumibles}
              />
            )}

          {effectiveScreen === 'ajustes' &&
            allowedScreens.includes('ajustes') && (
              <AjustesScreen
                catalogos={catalogos}
                userSession={session}
                currentTheme={themeId}
                onSelectTheme={handleSelectTheme}
                onSyncManual={syncAllData}
                syncing={loadingCatalogs}
                lastSyncedAt={lastSyncedAt}
                mostrarCostosConsumibles={mostrarCostosConsumibles}
                onToggleCostosConsumibles={handleToggleCostosConsumibles}
                onNavigateToInventario={
                  allowedScreens.includes('inventario')
                    ? () => navigateTo('inventario')
                    : undefined
                }
                onDatabaseChanged={handleDatabaseChanged}
              />
            )}
        </main>
      </div>

      {/* Bottom Tab Navigation (Mobile-First Thumb Zone) */}
      <nav
        aria-label="Navegación móvil"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div
          className={
            mobileGridClass
              ? `grid ${mobileGridClass} h-16`
              : 'flex h-16 overflow-x-auto scrollbar-none px-1'
          }
        >
          {allowedNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = effectiveScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                  mobileGridClass ? '' : 'min-w-[70px] flex-1 px-1.5 shrink-0'
                } ${
                  isActive ? 'text-blue-600' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="text-[10px] font-semibold tracking-tight leading-none whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
