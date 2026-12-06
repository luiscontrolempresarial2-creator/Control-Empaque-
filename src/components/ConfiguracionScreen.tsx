import React, { useState } from 'react';
import { Edit3, Plus, Power, Save, X } from 'lucide-react';
import {
  type ConfigTableName,
  toggleCatalogRowStatus,
  upsertCatalogRow,
} from '../lib/dataService';
import { getCapacidadFardosHora, getCapacidadKgHora, isRowActive } from '../lib/oee';
import { isSupabaseConfigured } from '../lib/supabase';
import type { CatalogosState, UserSession } from '../types/database';
import { UsuariosTab } from './UsuariosTab';

interface ConfiguracionScreenProps {
  catalogos: CatalogosState;
  onRefresh: () => Promise<void>;
  userSession: UserSession;
  onSessionRefresh: () => void;
  mostrarCostosConsumibles?: boolean;
}

type ConfigTabId = ConfigTableName | 'usuarios';

const TABS: { id: ConfigTabId; label: string; supportsStatus: boolean }[] = [
  { id: 'lineas', label: 'Líneas', supportsStatus: false },
  { id: 'equipos', label: 'Equipos', supportsStatus: true },
  { id: 'turnos', label: 'Turnos', supportsStatus: false },
  { id: 'productos', label: 'Productos', supportsStatus: true },
  { id: 'materiales', label: 'Materiales', supportsStatus: false },
  { id: 'consumibles_catalogo', label: 'Consumibles', supportsStatus: true },
  { id: 'personal', label: 'Personal', supportsStatus: false },
  { id: 'causas_parada', label: 'Causas Parada', supportsStatus: false },
  { id: 'usuarios', label: 'Usuarios', supportsStatus: true },
];

export const ConfiguracionScreen: React.FC<ConfiguracionScreenProps> = ({
  catalogos,
  onRefresh,
  userSession,
  onSessionRefresh,
  mostrarCostosConsumibles = false,
}) => {
  const [activeTab, setActiveTab] = useState<ConfigTabId>('lineas');
  const [editingKey, setEditingKey] = useState<string | number | null>(null);
  const [showForm, setShowForm] = useState<boolean>(false);
  const [formData, setFormData] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const visibleTabs =
    userSession.rol === 'Administrador'
      ? TABS
      : TABS.filter((t) => t.id !== 'usuarios');

  const activeTabMeta = visibleTabs.find((t) => t.id === activeTab) || visibleTabs[0];

  const getPrimaryKeyValue = (row: Record<string, unknown>): string | number => {
    if (
      activeTab === 'lineas' ||
      activeTab === 'equipos' ||
      activeTab === 'turnos' ||
      activeTab === 'productos'
    ) {
      return row.codigo as string;
    }
    return row.id as string | number;
  };

  const openCreateForm = () => {
    setEditingKey(null);
    setError(null);
    const defaults: Record<string, string> = {};
    if (activeTab === 'lineas') {
      defaults.capacidad_kg_hora = '0';
      defaults.capacidad_fardos_hora = '0';
    } else if (activeTab === 'equipos') {
      defaults.tipo_equipo = 'Maquina';
      defaults.linea = catalogos.lineas[0]?.codigo || '';
      defaults.capacidad_kg_hora = '0';
      defaults.capacidad_fardos_hora = '0';
    } else if (activeTab === 'turnos') {
      defaults.horas = '8';
    } else if (activeTab === 'productos') {
      defaults.paquetes_por_fardo = '12';
      defaults.peso_unitario = '1';
    } else if (activeTab === 'materiales') {
      defaults.tipo_material = 'Primario';
    } else if (activeTab === 'consumibles_catalogo') {
      defaults.categoria = 'Cuchillas / Corte';
      defaults.unidad = 'Unidad';
      defaults.costo_unitario = '0';
    } else if (activeTab === 'personal') {
      defaults.rol = 'Operador';
      defaults.linea = catalogos.lineas[0]?.codigo || '';
    } else if (activeTab === 'causas_parada') {
      defaults.tipo_evento = 'Parada por Falla';
      defaults.tipo_falla = 'Mecánica';
    }
    setFormData(defaults);
    setShowForm(true);
  };

  const openEditForm = (row: Record<string, unknown>) => {
    setEditingKey(getPrimaryKeyValue(row));
    setError(null);
    const mapped: Record<string, string> = {};
    Object.entries(row).forEach(([k, v]) => {
      if (v !== null && v !== undefined) {
        mapped[k] = String(v);
      }
    });
    setFormData(mapped);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      setError('Configura Supabase antes de guardar parámetros.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      let payload: Record<string, unknown> = {};

      if (activeTab === 'lineas') {
        payload = {
          codigo: formData.codigo || '',
          nombre: formData.nombre || '',
          capacidad_kg_hora: Number(formData.capacidad_kg_hora) || 0,
          capacidad_fardos_hora: Number(formData.capacidad_fardos_hora) || 0,
        };
      } else if (activeTab === 'equipos') {
        payload = {
          codigo: formData.codigo || '',
          linea: formData.linea || '',
          tipo_equipo: formData.tipo_equipo || 'Maquina',
          capacidad_kg_hora: Number(formData.capacidad_kg_hora) || 0,
          capacidad_fardos_hora: Number(formData.capacidad_fardos_hora) || 0,
          ...(editingKey ? {} : { estado: 'Activa' }),
        };
      } else if (activeTab === 'turnos') {
        payload = {
          codigo: formData.codigo || '',
          nombre: formData.nombre || '',
          horas: Number(formData.horas) || 8,
          hora_inicio: formData.hora_inicio || null,
          hora_fin: formData.hora_fin || null,
        };
      } else if (activeTab === 'productos') {
        payload = {
          codigo: formData.codigo || '',
          presentacion: formData.presentacion || '',
          paquetes_por_fardo: Number(formData.paquetes_por_fardo) || 1,
          peso_unitario: Number(formData.peso_unitario) || 0,
          codigo_material_primario: formData.codigo_material_primario || null,
          codigo_material_secundario: formData.codigo_material_secundario || null,
          ...(editingKey ? {} : { estado: 'Activo' }),
        };
      } else if (activeTab === 'materiales') {
        payload = {
          codigo: formData.codigo || '',
          tipo_material: formData.tipo_material || 'Primario',
          presentacion: formData.presentacion || '',
          referencia: formData.referencia || null,
          proveedor: formData.proveedor || '',
        };
      } else if (activeTab === 'consumibles_catalogo') {
        payload = {
          codigo: formData.codigo || '',
          descripcion: formData.descripcion || '',
          categoria: formData.categoria || 'General',
          unidad: formData.unidad || 'Unidad',
          costo_unitario: Number(formData.costo_unitario) || 0,
          ...(editingKey ? {} : { activo: true }),
        };
      } else if (activeTab === 'personal') {
        payload = {
          codigo: formData.codigo || null,
          nombre: formData.nombre || '',
          rol: formData.rol || 'Operador',
          linea: formData.linea || null,
        };
      } else if (activeTab === 'causas_parada') {
        payload = {
          tipo_evento: formData.tipo_evento || 'Parada por Falla',
          tipo_falla: formData.tipo_falla || 'Mecánica',
          causa: formData.causa || '',
        };
      }

      if (activeTab === 'usuarios') return;

      await upsertCatalogRow(activeTab as ConfigTableName, payload, editingKey ?? undefined);
      setShowForm(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar registro.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (row: Record<string, unknown>) => {
    if (!isSupabaseConfigured || activeTab === 'usuarios') return;
    setError(null);
    try {
      await toggleCatalogRowStatus(activeTab as ConfigTableName, row);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cambiar estado.');
    }
  };

  const currentRows = (() => {
    switch (activeTab) {
      case 'lineas':
        return catalogos.lineas;
      case 'equipos':
        return catalogos.equipos;
      case 'turnos':
        return catalogos.turnos;
      case 'productos':
        return catalogos.productos;
      case 'materiales':
        return catalogos.materiales;
      case 'consumibles_catalogo':
        return catalogos.consumibles;
      case 'personal':
        return catalogos.personal;
      case 'causas_parada':
        return catalogos.causasParada;
      default:
        return [];
    }
  })();

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1">
        {visibleTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setActiveTab(tab.id);
              setShowForm(false);
              setError(null);
            }}
            className={`min-h-[40px] rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'usuarios' && userSession.rol === 'Administrador' ? (
        <UsuariosTab
          lineas={catalogos.lineas}
          currentUserId={userSession.id}
          onSessionRefresh={onSessionRefresh}
        />
      ) : (
        <>
      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-blue-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              {editingKey ? 'Editar Registro' : 'Nuevo Registro'} · {activeTabMeta.label}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {activeTab !== 'causas_parada' && (
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Código
                </span>
                <input
                  type="text"
                  required={activeTab !== 'personal'}
                  disabled={
                    Boolean(editingKey) &&
                    ['lineas', 'equipos', 'turnos', 'productos'].includes(activeTab)
                  }
                  value={formData.codigo || ''}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, codigo: e.target.value }))
                  }
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm disabled:bg-slate-100"
                />
              </label>
            )}

            {(activeTab === 'lineas' ||
              activeTab === 'turnos' ||
              activeTab === 'personal') && (
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">
                  Nombre
                </span>
                <input
                  type="text"
                  required
                  value={formData.nombre || ''}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, nombre: e.target.value }))
                  }
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            )}

            {activeTab === 'lineas' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Capacidad Kg/h
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.capacidad_kg_hora || '0'}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        capacidad_kg_hora: e.target.value,
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Capacidad Fardos/h
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.capacidad_fardos_hora || '0'}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        capacidad_fardos_hora: e.target.value,
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>
              </>
            )}

            {activeTab === 'equipos' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Línea
                  </span>
                  <select
                    required
                    value={formData.linea || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, linea: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Seleccionar...</option>
                    {catalogos.lineas.map((l) => (
                      <option key={l.codigo} value={l.codigo}>
                        {l.nombre} ({l.codigo})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Tipo de Equipo
                  </span>
                  <select
                    value={formData.tipo_equipo || 'Maquina'}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, tipo_equipo: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Maquina">Máquina</option>
                    <option value="Enfardadora">Enfardadora</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Capacidad Kg/h
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.capacidad_kg_hora || '0'}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        capacidad_kg_hora: e.target.value,
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Capacidad Fardos/h
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={formData.capacidad_fardos_hora || '0'}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        capacidad_fardos_hora: e.target.value,
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>
              </>
            )}

            {activeTab === 'turnos' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Horas Programadas
                  </span>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    required
                    value={formData.horas || '8'}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, horas: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Hora Inicio
                  </span>
                  <input
                    type="time"
                    value={formData.hora_inicio || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, hora_inicio: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Hora Fin
                  </span>
                  <input
                    type="time"
                    value={formData.hora_fin || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, hora_fin: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>
              </>
            )}

            {activeTab === 'productos' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Presentación / Nombre
                  </span>
                  <input
                    type="text"
                    required
                    value={formData.presentacion || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, presentacion: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Paquetes por Fardo
                  </span>
                  <input
                    type="number"
                    min="1"
                    required
                    value={formData.paquetes_por_fardo || '12'}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        paquetes_por_fardo: e.target.value,
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Peso Unitario (Kg)
                  </span>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    required
                    value={formData.peso_unitario || '1'}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, peso_unitario: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Material Primario Sugerido
                  </span>
                  <select
                    value={formData.codigo_material_primario || ''}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        codigo_material_primario: e.target.value,
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Ninguno</option>
                    {catalogos.materiales.map((m) => (
                      <option key={String(m.id)} value={m.codigo}>
                        {m.codigo} · {m.presentacion || m.referencia || ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Material Secundario Sugerido
                  </span>
                  <select
                    value={formData.codigo_material_secundario || ''}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        codigo_material_secundario: e.target.value,
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Ninguno</option>
                    {catalogos.materiales.map((m) => (
                      <option key={String(m.id)} value={m.codigo}>
                        {m.codigo} · {m.presentacion || m.referencia || ''}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            {activeTab === 'materiales' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Tipo de Material
                  </span>
                  <select
                    value={formData.tipo_material || 'Primario'}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, tipo_material: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Primario">Primario</option>
                    <option value="Secundario">Secundario</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Presentación
                  </span>
                  <input
                    type="text"
                    required
                    value={formData.presentacion || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, presentacion: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Referencia
                  </span>
                  <input
                    type="text"
                    value={formData.referencia || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, referencia: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Proveedor * (ej. Gentoflex, Infleveca)
                  </span>
                  <input
                    type="text"
                    required
                    placeholder="Nombre del proveedor"
                    value={formData.proveedor || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, proveedor: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </>
            )}

            {activeTab === 'consumibles_catalogo' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Descripción / Nombre
                  </span>
                  <input
                    type="text"
                    required
                    value={formData.descripcion || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, descripcion: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Categoría
                  </span>
                  <input
                    type="text"
                    required
                    value={formData.categoria || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, categoria: e.target.value }))
                    }
                    placeholder="Ej. Cuchillas, Resistencias, Correas"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Unidad de Medida
                  </span>
                  <select
                    value={formData.unidad || 'Unidad'}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, unidad: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Unidad">Unidad</option>
                    <option value="Juego">Juego</option>
                    <option value="Metro">Metro</option>
                    <option value="Rollo">Rollo</option>
                    <option value="Litro">Litro</option>
                    <option value="Kg">Kg</option>
                  </select>
                </label>
                {mostrarCostosConsumibles && (
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-slate-700">
                      Costo Unitario ($)
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={formData.costo_unitario || '0'}
                      onChange={(e) =>
                        setFormData((p) => ({ ...p, costo_unitario: e.target.value }))
                      }
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </label>
                )}
              </>
            )}

            {activeTab === 'personal' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Rol
                  </span>
                  <select
                    value={formData.rol || 'Operador'}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, rol: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Operador">Operador</option>
                    <option value="Supervisor">Supervisor</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Línea Asignada (opcional)
                  </span>
                  <select
                    value={formData.linea || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, linea: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">Todas</option>
                    {catalogos.lineas.map((l) => (
                      <option key={l.codigo} value={l.codigo}>
                        {l.nombre}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            {activeTab === 'causas_parada' && (
              <>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Tipo de Evento
                  </span>
                  <select
                    value={formData.tipo_evento || 'Parada por Falla'}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, tipo_evento: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Parada por Falla">Parada por Falla</option>
                    <option value="Parada Operacional">Parada Operacional</option>
                    <option value="Parada Logística">Parada Logística</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Tipo de Falla
                  </span>
                  <select
                    value={formData.tipo_falla || 'Mecánica'}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, tipo_falla: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="Mecánica">Mecánica</option>
                    <option value="Eléctrica">Eléctrica</option>
                    <option value="Neumática">Neumática</option>
                    <option value="Operacional">Operacional</option>
                    <option value="Logística">Logística</option>
                  </select>
                </label>
                <label className="block sm:col-span-2 lg:col-span-1">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Causa
                  </span>
                  <input
                    type="text"
                    required
                    value={formData.causa || ''}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, causa: e.target.value }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? 'Guardando...' : 'Guardar en Supabase'}</span>
            </button>
          </div>
        </form>
      )}

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {activeTabMeta.label} ({currentRows.length})
            </h2>
            <p className="text-xs text-slate-500">
              Administra registros directamente en la tabla {activeTab}
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Agregar</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Identificador / Nombre</th>
                <th className="px-4 py-3 font-semibold">Detalles</th>
                {activeTabMeta.supportsStatus && (
                  <th className="px-4 py-3 font-semibold">Estado</th>
                )}
                <th className="px-4 py-3 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currentRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={activeTabMeta.supportsStatus ? 4 : 3}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No hay registros cargados en {activeTab}.
                  </td>
                </tr>
              ) : (
                currentRows.map((row) => {
                  const r = row as unknown as Record<string, unknown>;
                  const active =
                    activeTab === 'consumibles_catalogo'
                      ? r.activo !== false
                      : isRowActive(row as { estado?: string | null });
                  const pkVal = getPrimaryKeyValue(r);

                  let title = '';
                  let detail = '';

                  if (activeTab === 'lineas') {
                    title = `${r.nombre || ''} (${r.codigo})`;
                    detail = `Capacidad: ${r.capacidad_kg_hora || 0} kg/h · ${
                      r.capacidad_fardos_hora || 0
                    } fardos/h`;
                  } else if (activeTab === 'equipos') {
                    title = String(r.codigo || '');
                    detail = `Línea ${r.linea || ''} · ${
                      r.tipo_equipo || 'Maquina'
                    } · ${getCapacidadKgHora(row as never)} kg/h · ${getCapacidadFardosHora(
                      row as never
                    )} fardos/h`;
                  } else if (activeTab === 'turnos') {
                    title = `${r.nombre || ''} (${r.codigo})`;
                    detail = `${r.horas || 8}h programadas${
                      r.hora_inicio ? ` (${r.hora_inicio} - ${r.hora_fin})` : ''
                    }`;
                  } else if (activeTab === 'productos') {
                    title = `${r.presentacion || ''} (${r.codigo})`;
                    detail = `${r.paquetes_por_fardo} pq/fardo · ${r.peso_unitario} kg/pq`;
                  } else if (activeTab === 'materiales') {
                    title = `${r.codigo} · ${r.proveedor || 'Sin proveedor'}`;
                    detail = `${r.tipo_material || 'Material'} · ${
                      r.presentacion || r.referencia || 'Sin descripción'
                    }${r.referencia && r.presentacion ? ` (${r.referencia})` : ''}`;
                  } else if (activeTab === 'consumibles_catalogo') {
                    title = `${r.codigo} · ${r.descripcion || ''}`;
                    detail = `${r.categoria || 'General'} · Unidad: ${
                      r.unidad || 'Und'
                    }${
                      mostrarCostosConsumibles
                        ? ` · Costo: $${Number(r.costo_unitario || 0).toFixed(2)}`
                        : ''
                    }`;
                  } else if (activeTab === 'personal') {
                    title = String(r.nombre || '');
                    detail = `${r.rol || 'Operador'}${
                      r.linea ? ` · Línea ${r.linea}` : ''
                    }${r.codigo ? ` · ${r.codigo}` : ''}`;
                  } else if (activeTab === 'causas_parada') {
                    title = String(r.causa || '');
                    detail = `${r.tipo_evento || ''} · ${r.tipo_falla || ''}`;
                  }

                  return (
                    <tr key={String(pkVal)} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {title}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{detail}</td>
                      {activeTabMeta.supportsStatus && (
                        <td className="px-4 py-3">
                          <span
                            className={`font-semibold ${
                              active ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {active ? 'Activo' : 'Inactivo'}
                          </span>
                        </td>
                      )}
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditForm(r)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Editar</span>
                          </button>
                          {activeTabMeta.supportsStatus && (
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(r)}
                              className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                                active
                                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                  : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              }`}
                            >
                              <Power className="h-3.5 w-3.5" />
                              <span>{active ? 'Inactivar' : 'Activar'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
        </>
      )}
    </div>
  );
};
