import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Lock,
  RotateCcw,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react';
import { fetchCompanyProfile } from '../lib/dataService';
import {
  disconnectCustomSupabaseConnection,
  getActiveSupabaseConfig,
  reinitializeSupabaseClient,
  testSupabaseConnection,
  verifySupportMasterKey,
  type ActiveSupabaseConfig,
} from '../lib/supabase';

interface DatabaseConnectionModalProps {
  open: boolean;
  onClose: () => void;
  onConnected: (config: ActiveSupabaseConfig) => void;
  onDisconnected?: (config: ActiveSupabaseConfig) => void;
}

export const DatabaseConnectionModal: React.FC<DatabaseConnectionModalProps> = ({
  open,
  onClose,
  onConnected,
  onDisconnected,
}) => {
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);
  const [masterKeyInput, setMasterKeyInput] = useState<string>('');
  const [showMasterKey, setShowMasterKey] = useState<boolean>(false);
  const [verifyingKey, setVerifyingKey] = useState<boolean>(false);
  const [masterKeyError, setMasterKeyError] = useState<string | null>(null);

  const [companyName, setCompanyName] = useState<string>('');
  const [supabaseUrl, setSupabaseUrl] = useState<string>('');
  const [anonKey, setAnonKey] = useState<string>('');
  const [showKey, setShowKey] = useState<boolean>(false);
  const [testing, setTesting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [currentConfig, setCurrentConfig] = useState<ActiveSupabaseConfig>(() =>
    getActiveSupabaseConfig()
  );

  useEffect(() => {
    if (!open) return;
    const active = getActiveSupabaseConfig();
    setCurrentConfig(active);
    // Siempre bloqueado al abrir; no exponer URL ni Anon Key hasta validar clave maestra
    setIsUnlocked(false);
    setMasterKeyInput('');
    setShowMasterKey(false);
    setVerifyingKey(false);
    setMasterKeyError(null);
    setCompanyName('');
    setSupabaseUrl('');
    setAnonKey('');
    setShowKey(false);
    setError(null);
  }, [open]);

  if (!open) return null;

  const handleVerifyMasterKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setMasterKeyError(null);
    setVerifyingKey(true);

    try {
      const ok = await verifySupportMasterKey(masterKeyInput);
      if (!ok) {
        setMasterKeyError('Acceso restringido al Administrador de Sistema');
        setMasterKeyInput('');
        return;
      }

      const active = getActiveSupabaseConfig();
      setCurrentConfig(active);
      setCompanyName(active.isCustom ? active.companyName : '');
      setSupabaseUrl(active.isCustom ? active.url : '');
      setAnonKey(active.isCustom ? active.anonKey : '');
      setMasterKeyInput('');
      setShowMasterKey(false);
      setMasterKeyError(null);
      setIsUnlocked(true);
    } finally {
      setVerifyingKey(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUnlocked) return;
    setError(null);

    const trimmedCompany = companyName.trim();

    setTesting(true);
    try {
      const valid = await testSupabaseConnection(supabaseUrl, anonKey);
      const updated = reinitializeSupabaseClient({
        url: valid.url,
        anonKey: valid.anonKey,
        companyName: trimmedCompany || undefined,
      });
      await fetchCompanyProfile().catch(() => null);
      onConnected(updated);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo conectar con la base de datos de Supabase.'
      );
    } finally {
      setTesting(false);
    }
  };

  const handleRestoreDefault = async () => {
    if (!isUnlocked) return;
    const reverted = disconnectCustomSupabaseConnection();
    await fetchCompanyProfile().catch(() => null);
    onDisconnected?.(reverted);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-db-connection-title"
    >
      {!isUnlocked ? (
        <form
          onSubmit={handleVerifyMasterKey}
          className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-start gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shrink-0">
                <Lock className="h-5 w-5 text-amber-400" />
              </div>
              <div>
                <h3
                  id="modal-db-connection-title"
                  className="text-base font-semibold text-slate-900"
                >
                  Conectar Base de Datos / Empresa
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Verificación requerida de Soporte Técnico.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={verifyingKey}
              onClick={onClose}
              aria-label="Cerrar ventana de verificación"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 leading-relaxed">
            Para visualizar o modificar las credenciales de conexión a Supabase (
            <span className="font-mono font-semibold text-slate-800">
              URL / Anon Key
            </span>
            ), ingresa primero la <strong>Clave Maestra de Soporte</strong>.
          </div>

          <label className="block">
            <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
              Clave Maestra de Soporte *
            </span>
            <div className="relative">
              <input
                type={showMasterKey ? 'text' : 'password'}
                required
                autoFocus
                disabled={verifyingKey}
                autoComplete="off"
                spellCheck={false}
                placeholder="Ingresa la clave maestra de soporte"
                value={masterKeyInput}
                onChange={(e) => {
                  setMasterKeyInput(e.target.value);
                  if (masterKeyError) setMasterKeyError(null);
                }}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white pl-3.5 pr-11 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowMasterKey((prev) => !prev)}
                aria-label={showMasterKey ? 'Ocultar clave' : 'Mostrar clave'}
                className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:text-slate-700"
              >
                {showMasterKey ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </label>

          {masterKeyError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <span>{masterKeyError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={verifyingKey}
              onClick={onClose}
              className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={verifyingKey || !masterKeyInput.trim()}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4 text-blue-400" />
              <span>{verifyingKey ? 'Validando...' : 'Desbloquear Acceso'}</span>
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-start gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shrink-0">
                <Server className="h-5 w-5 text-blue-400" />
              </div>
              <div>
                <h3
                  id="modal-db-connection-title"
                  className="text-base font-semibold text-slate-900"
                >
                  Conectar Base de Datos / Empresa
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Configura credenciales independientes de Supabase para este dispositivo.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={testing}
              onClick={onClose}
              aria-label="Cerrar ventana de conexión"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-700">
                Conexión actual:
              </span>
              <span className="font-mono text-[11px] font-semibold text-blue-700">
                {currentConfig.source === 'env'
                  ? 'Variables de Entorno (Vercel)'
                  : currentConfig.isCustom
                    ? 'Base de Datos Personalizada'
                    : 'Predeterminada (Respaldo)'}
              </span>
            </div>
            <div className="text-slate-600 truncate">
              <strong className="text-slate-900">{currentConfig.companyName}</strong>
              {' · '}
              <span className="font-mono text-[11px]">{currentConfig.url}</span>
            </div>
          </div>

          <div className="space-y-3.5">
            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                Nombre de la Empresa / Planta (Opcional)
              </span>
              <input
                type="text"
                disabled={testing}
                placeholder="Se leerá automáticamente de configuracion_sistema si existe"
                value={companyName}
                onChange={(e) => {
                  setCompanyName(e.target.value);
                  if (error) setError(null);
                }}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Link2 className="h-3.5 w-3.5 text-slate-400" />
                Supabase Project URL *
              </span>
              <input
                type="url"
                required
                disabled={testing}
                spellCheck={false}
                autoComplete="off"
                placeholder="https://tu-proyecto.supabase.co"
                value={supabaseUrl}
                onChange={(e) => {
                  setSupabaseUrl(e.target.value);
                  if (error) setError(null);
                }}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              <span className="mt-1 block text-[11px] text-slate-500">
                Puedes pegar la URL base o con sufijo /rest/v1/; se normalizará automáticamente.
              </span>
            </label>

            <label className="block">
              <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <KeyRound className="h-3.5 w-3.5 text-slate-400" />
                Supabase Anon Key *
              </span>
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  required
                  disabled={testing}
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6..."
                  value={anonKey}
                  onChange={(e) => {
                    setAnonKey(e.target.value);
                    if (error) setError(null);
                  }}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white pl-3.5 pr-11 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowKey((prev) => !prev)}
                  aria-label={showKey ? 'Ocultar clave' : 'Mostrar clave'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:text-slate-700"
                >
                  {showKey ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </label>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-500">
            Al guardar una nueva conexión se verificará el acceso a la tabla{' '}
            <span className="font-mono font-semibold text-slate-700">
              usuarios_sistema
            </span>{' '}
            y se cerrará cualquier sesión anterior en este dispositivo.
          </p>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            {currentConfig.isCustom ? (
              <button
                type="button"
                disabled={testing}
                onClick={handleRestoreDefault}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Usar Predeterminada</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <Database className="h-3.5 w-3.5" />
                <span>Modo Multiempresa</span>
              </span>
            )}

            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <button
                type="button"
                disabled={testing}
                onClick={onClose}
                className="inline-flex min-h-[42px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={testing}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {testing ? 'Probando Conexión...' : 'Probar Conexión y Guardar'}
                </span>
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
