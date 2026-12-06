import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWA';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-4 right-4 z-50 flex items-center justify-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900 shadow-md md:bottom-4 md:left-auto md:right-4 md:w-auto"
    >
      <WifiOff className="h-4 w-4 text-amber-700 shrink-0" />
      <span>Sin conexión a internet — Mostrando interfaz en caché</span>
    </div>
  );
};
