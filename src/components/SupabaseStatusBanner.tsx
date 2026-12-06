import React from 'react';
import { Database, AlertTriangle } from 'lucide-react';
import { getIsSupabaseConfigured } from '../lib/supabase';

interface SupabaseStatusBannerProps {
  errorMessage?: string | null;
  onRetry?: () => void;
}

export const SupabaseStatusBanner: React.FC<SupabaseStatusBannerProps> = ({
  errorMessage,
  onRetry,
}) => {
  if (!getIsSupabaseConfigured()) {
    return (
      <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-slate-900">
        <div className="flex items-start gap-3">
          <Database className="mt-0.5 h-5 w-5 text-amber-700 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-sm font-semibold text-amber-950">
              Conexión a Supabase pendiente de configurar
            </h2>
            <p className="text-xs leading-relaxed text-amber-900">
              Configura la URL y Anon Key de tu empresa desde{' '}
              <strong>Conectar Base de Datos / Empresa</strong> o en las variables de entorno para sincronizar los datos en tiempo real.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <div className="mb-6 rounded-xl border border-red-300 bg-red-50 p-4 text-red-950">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 text-red-700 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold">Error de consulta en Supabase</h2>
              <p className="mt-0.5 text-xs text-red-800">{errorMessage}</p>
            </div>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="min-h-[40px] rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
            >
              Reintentar
            </button>
          )}
        </div>
      </div>
    );
  }

  return null;
};
