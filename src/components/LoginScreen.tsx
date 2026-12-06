import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Lock,
  LogIn,
  PackageCheck,
  Server,
  User,
} from 'lucide-react';
import { fetchCompanyProfile, loginWithCredentials } from '../lib/dataService';
import {
  getActiveSupabaseConfig,
  getDisplayCompanyProfile,
  subscribeSupabaseConfig,
  type ActiveSupabaseConfig,
  type CompanyProfile,
} from '../lib/supabase';
import type { UserSession } from '../types/database';
import { DatabaseConnectionModal } from './DatabaseConnectionModal';

interface LoginScreenProps {
  onLoginSuccess: (session: UserSession) => void;
  onDatabaseChanged?: (config: ActiveSupabaseConfig) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLoginSuccess,
  onDatabaseChanged,
}) => {
  const [usuario, setUsuario] = useState('');
  const [clave, setClave] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null);
  const [showDbModal, setShowDbModal] = useState(false);
  const [dbConfig, setDbConfig] = useState<ActiveSupabaseConfig>(() =>
    getActiveSupabaseConfig()
  );
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile>(() =>
    getDisplayCompanyProfile()
  );

  useEffect(() => {
    setDbConfig(getActiveSupabaseConfig());
    setCompanyProfile(getDisplayCompanyProfile());
    return subscribeSupabaseConfig(() => {
      setDbConfig(getActiveSupabaseConfig());
      setCompanyProfile(getDisplayCompanyProfile());
    });
  }, []);

  // Carga automática de nombre_empresa y descripcion_empresa desde configuracion_sistema
  useEffect(() => {
    void fetchCompanyProfile()
      .then(() => {
        setCompanyProfile(getDisplayCompanyProfile());
      })
      .catch(() => {
        // Usar nombre de respaldo si aún no hay conexión
      });
  }, [dbConfig.url, dbConfig.anonKey]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!usuario.trim() || !clave) {
      setError('Usuario o contraseña incorrectos.');
      return;
    }

    setLoading(true);
    try {
      const session = await loginWithCredentials(usuario.trim(), clave);
      onLoginSuccess(session);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Usuario o contraseña incorrectos.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleDbConnected = (cfg: ActiveSupabaseConfig) => {
    setDbConfig(cfg);
    const display = getDisplayCompanyProfile();
    setCompanyProfile(display);
    setError(null);
    setClave('');
    setConnectionNotice(
      `Conectado correctamente a "${display.nombreEmpresa}". Ingresa tus credenciales de usuario.`
    );
    onDatabaseChanged?.(cfg);
  };

  const handleDbRestored = (cfg: ActiveSupabaseConfig) => {
    setDbConfig(cfg);
    const display = getDisplayCompanyProfile();
    setCompanyProfile(display);
    setError(null);
    setClave('');
    setConnectionNotice(
      `Conexión restaurada a "${display.nombreEmpresa}".`
    );
    onDatabaseChanged?.(cfg);
  };

  return (
    <div className="relative min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      {/* Botón discreto en esquina superior derecha para conexión multiempresa */}
      <div className="w-full max-w-md flex justify-end mb-3 sm:mb-0 sm:fixed sm:top-4 sm:right-5 sm:w-auto z-10">
        <button
          type="button"
          onClick={() => setShowDbModal(true)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white/90 px-3 py-1.5 text-xs font-medium text-slate-600 shadow-2xs backdrop-blur-xs transition-colors hover:border-slate-300 hover:bg-white hover:text-slate-900"
        >
          <Server className="h-3.5 w-3.5 text-blue-600 shrink-0" />
          <span>Conectar Base de Datos / Empresa</span>
        </button>
      </div>

      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs">
        <div className="flex items-start gap-3 pb-5 border-b border-slate-100">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white shrink-0 mt-0.5">
            <PackageCheck className="h-6 w-6 text-blue-400" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">
              Control Empaque OEE
            </div>
            <h1 className="mt-0.5 flex items-center gap-1.5 font-display text-lg font-bold tracking-tight text-slate-900">
              <Building2 className="h-4 w-4 text-slate-500 shrink-0" />
              <span className="truncate">{companyProfile.nombreEmpresa}</span>
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 leading-snug">
              {companyProfile.descripcionEmpresa ||
                'Acceso al sistema industrial de producción'}
            </p>
          </div>
        </div>

        <form onSubmit={handleLogin} className="mt-6 space-y-4">
          {connectionNotice && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>{connectionNotice}</span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
              {error}
            </div>
          )}

          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <User className="h-3.5 w-3.5 text-slate-400" />
              Usuario
            </span>
            <input
              type="text"
              required
              autoComplete="username"
              placeholder="Ingresa tu usuario"
              value={usuario}
              onChange={(e) => setUsuario(e.target.value)}
              className="w-full min-h-[46px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Lock className="h-3.5 w-3.5 text-slate-400" />
              Contraseña
            </span>
            <input
              type="password"
              required
              autoComplete="current-password"
              placeholder="••••••••"
              value={clave}
              onChange={(e) => setClave(e.target.value)}
              className="w-full min-h-[46px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="mt-2 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 active:scale-[0.99] disabled:opacity-50"
          >
            <LogIn className="h-4 w-4" />
            <span>{loading ? 'Validando acceso...' : 'Iniciar Sesión'}</span>
          </button>
        </form>
      </div>

      <DatabaseConnectionModal
        open={showDbModal}
        onClose={() => setShowDbModal(false)}
        onConnected={handleDbConnected}
        onDisconnected={handleDbRestored}
      />
    </div>
  );
};
