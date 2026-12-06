import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Plus, Power, Save, Shield, X } from 'lucide-react';
import {
  fetchUsuariosSistema,
  normalizeUserRole,
  toggleUsuarioSistemaActivo,
  upsertUsuarioSistema,
} from '../lib/dataService';
import type { Linea, UserRole, UsuarioSistema } from '../types/database';

interface UsuariosTabProps {
  lineas: Linea[];
  currentUserId: string | number;
  onSessionRefresh?: () => void;
}

const ROLES: UserRole[] = [
  'Administrador',
  'Analista Técnico',
  'Operador',
  'Lector',
];

export const UsuariosTab: React.FC<UsuariosTabProps> = ({
  lineas,
  currentUserId,
  onSessionRefresh,
}) => {
  const [usuarios, setUsuarios] = useState<UsuarioSistema[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [usuario, setUsuario] = useState('');
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [clave, setClave] = useState('');
  const [rol, setRol] = useState<UserRole>('Operador');
  const [lineaAsignada, setLineaAsignada] = useState('Todas');
  const [saving, setSaving] = useState(false);

  const loadUsuarios = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchUsuariosSistema();
      setUsuarios(list);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al cargar usuarios.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUsuarios();
  }, [loadUsuarios]);

  const openCreate = () => {
    setEditingId(null);
    setUsuario('');
    setNombreCompleto('');
    setClave('');
    setRol('Operador');
    setLineaAsignada('Todas');
    setError(null);
    setShowForm(true);
  };

  const openEdit = (u: UsuarioSistema) => {
    setEditingId(u.id);
    setUsuario(u.usuario);
    setNombreCompleto(u.nombre_completo);
    setClave('');
    setRol(normalizeUserRole(u.rol));
    setLineaAsignada(u.linea_asignada || 'Todas');
    setError(null);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await upsertUsuarioSistema(
        {
          usuario: usuario.trim(),
          nombre_completo: nombreCompleto.trim(),
          clave: clave || undefined,
          rol,
          linea_asignada: lineaAsignada,
        },
        editingId ?? undefined
      );
      setShowForm(false);
      await loadUsuarios();
      if (editingId !== null && String(editingId) === String(currentUserId)) {
        onSessionRefresh?.();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al guardar usuario.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (u: UsuarioSistema) => {
    if (String(u.id) === String(currentUserId) && u.activo) {
      setError('No puedes inactivar tu propio usuario mientras estás conectado.');
      return;
    }
    setError(null);
    try {
      await toggleUsuarioSistemaActivo(u);
      await loadUsuarios();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al actualizar estado.'
      );
    }
  };

  return (
    <div className="space-y-5">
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
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-blue-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                {editingId ? 'Editar Usuario' : 'Nuevo Usuario del Sistema'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Usuario (Login)
              </span>
              <input
                type="text"
                required
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                placeholder="ej. jperez"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Nombre Completo
              </span>
              <input
                type="text"
                required
                value={nombreCompleto}
                onChange={(e) => setNombreCompleto(e.target.value)}
                placeholder="ej. Juan Pérez"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                {editingId
                  ? 'Nueva Contraseña (dejar vacío para mantener)'
                  : 'Contraseña'}
              </span>
              <input
                type="password"
                required={!editingId}
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                placeholder={editingId ? '••••••••' : 'Asignar clave'}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Rol de Acceso
              </span>
              <select
                value={rol}
                onChange={(e) => setRol(e.target.value as UserRole)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Línea Asignada
              </span>
              <select
                value={lineaAsignada}
                onChange={(e) => setLineaAsignada(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="Todas">Todas</option>
                {lineas.map((l) => (
                  <option key={l.codigo} value={l.codigo}>
                    {l.nombre} ({l.codigo})
                  </option>
                ))}
              </select>
            </label>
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
              <span>{saving ? 'Guardando...' : 'Guardar Usuario'}</span>
            </button>
          </div>
        </form>
      )}

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Usuarios del Sistema ({usuarios.length})
            </h2>
            <p className="text-xs text-slate-500">
              Administra cuentas, contraseñas, roles y líneas asignadas en usuarios_sistema
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Agregar Usuario</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 font-semibold">Nombre Completo</th>
                <th className="px-4 py-3 font-semibold">Usuario</th>
                <th className="px-4 py-3 font-semibold">Rol</th>
                <th className="px-4 py-3 font-semibold">Línea Asignada</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                <th className="px-4 py-3 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Cargando usuarios...
                  </td>
                </tr>
              ) : usuarios.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No hay usuarios registrados.
                  </td>
                </tr>
              ) : (
                usuarios.map((u) => (
                  <tr key={String(u.id)} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {u.nombre_completo}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">
                      {u.usuario}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {normalizeUserRole(u.rol)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {u.linea_asignada || 'Todas'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-semibold ${
                          u.activo ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {u.activo ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Editar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggle(u)}
                          className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                            u.activo
                              ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                              : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          }`}
                        >
                          <Power className="h-3.5 w-3.5" />
                          <span>{u.activo ? 'Inactivar' : 'Activar'}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
