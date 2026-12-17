// Base de datos (avanzado) de depof: the same tables depof's "Base de datos" button uses.
// Data lives in depof's database project (depof_db_tables + depof_db_rows, see supabase-depof-db.sql in the depof repo).
import { getSpace, getSpaceRoles } from './depof.server';

const REST = 'https://gcvxwimitqytrracyjlt.supabase.co/rest/v1';
// Publishable key: depof ships the same key to the browser.
const KEY = 'sb_publishable_QKh21pteda4AGgpd2Y3Kkw_1gfc_1rh';

export type DbColumnType = 'texto' | 'numero' | 'si_no' | 'fecha';
export type DbColumn = { name: string; type: DbColumnType };
type DbTable = { id: string; space_id: string; name: string; columns: DbColumn[]; created_at: string };
type DbRow = { id: string; table_id: string; data: Record<string, unknown>; created_at: string; updated_at: string };

export const COLUMN_TYPES = ['texto', 'numero', 'si_no', 'fecha'] as const;
const NAME_RE = /^[a-z_][a-z0-9_]{0,39}$/;
const MAX_COLUMNS = 30;
const MAX_ROWS_PER_CALL = 500;
const MAX_ROW_BYTES = 95_000;

export const normalizeName = (raw: string) =>
  raw.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

const enc = encodeURIComponent;

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${REST}/${path}`, { ...init, headers: { apikey: KEY, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers ?? {}) } });
  const text = await res.text();
  let body: { code?: string; message?: string } | null = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  if (!res.ok) {
    if (body?.code === 'PGRST205' || body?.code === '42P01' || body?.code === '42501') throw new Error('La base de datos de depof todavía no está preparada.');
    if (body?.code === '23505') throw new Error('Ya existe una tabla con ese nombre en este espacio.');
    if (body?.code === '23514') throw new Error('Los datos superan el tamaño permitido o no tienen el formato correcto.');
    throw new Error(`La base de datos respondió con un error (${res.status}).`);
  }
  return body as T;
}

async function requireEditor(spaceId: string, userName: string | undefined) {
  if (!userName?.trim()) throw new Error('Para cambiar la base de datos hace falta user_name: el nombre de depof del dueño o de un colaborador aprobado.');
  const role = (await getSpaceRoles([spaceId], userName))[spaceId] ?? 'visitor';
  if (role === 'visitor') throw new Error('Solo el dueño del espacio o un colaborador aprobado puede cambiar la base de datos.');
  return role;
}

export function cleanColumns(columns: { name: string; type: string }[]): DbColumn[] {
  if (!columns.length) throw new Error('La tabla necesita al menos una columna.');
  if (columns.length > MAX_COLUMNS) throw new Error(`Máximo ${MAX_COLUMNS} columnas por tabla.`);
  const out = columns.map(c => ({ name: normalizeName(c.name), type: c.type as DbColumnType }));
  for (const c of out) {
    if (!NAME_RE.test(c.name)) throw new Error('Cada columna necesita un nombre (letras, números o _).');
    if (c.name === 'id' || c.name === 'created_at') throw new Error('"id" y "created_at" ya los pone depof automáticamente.');
    if (!COLUMN_TYPES.includes(c.type)) throw new Error(`Tipo de columna no válido: ${c.type}. Usa texto, numero, si_no o fecha.`);
  }
  if (new Set(out.map(c => c.name)).size !== out.length) throw new Error('Hay columnas con el mismo nombre.');
  return out;
}

function coerce(type: DbColumnType, raw: unknown): unknown {
  if (raw === '' || raw === null || raw === undefined) return null;
  if (type === 'numero') { const n = Number(raw); return Number.isFinite(n) ? n : null; }
  if (type === 'si_no') return raw === true || raw === 'true' || raw === 1 || raw === 'si' || raw === 'sí';
  return String(raw);
}

// Same as depof's editor: only the table's columns are stored, each coerced to its type.
function cleanRow(table: DbTable, data: Record<string, unknown>, partial: boolean) {
  const known = new Map(table.columns.map(c => [c.name, c.type]));
  const unknown = Object.keys(data).filter(k => k !== 'id' && k !== 'created_at' && !known.has(k));
  if (unknown.length) throw new Error(`La tabla ${table.name} no tiene las columnas: ${unknown.join(', ')}. Columnas: ${[...known.keys()].join(', ')}.`);
  const out: Record<string, unknown> = {};
  for (const [name, type] of known) if (!partial || name in data) out[name] = coerce(type, data[name]);
  if (new TextEncoder().encode(JSON.stringify(out)).length > MAX_ROW_BYTES) throw new Error('Una fila supera el límite de 100 KB.');
  return out;
}

const flat = (r: DbRow) => ({ ...(r.data ?? {}), id: r.id, created_at: r.created_at });

async function getTable(spaceId: string, name: string) {
  const n = normalizeName(name);
  const rows = await req<DbTable[]>(`depof_db_tables?select=*&space_id=eq.${enc(spaceId)}&name=eq.${enc(n)}`);
  if (!rows[0]) throw new Error(`No existe la tabla "${n}" en este espacio. Usa action=list_tables.`);
  return rows[0];
}

export type DbAction = 'list_tables' | 'create_table' | 'update_columns' | 'delete_table' | 'list_rows' | 'insert_rows' | 'update_row' | 'delete_rows';

export async function runDbAction(a: { action: DbAction; space_id: string; user_name?: string; table?: string; columns?: { name: string; type: string }[]; rows?: Record<string, unknown>[]; row_id?: string; data?: Record<string, unknown>; row_ids?: string[]; confirm_table?: string; offset?: number; limit?: number }) {
  await getSpace(a.space_id);
  const needTable = () => { if (!a.table) throw new Error('Falta table: el nombre de la tabla.'); return a.table; };
  switch (a.action) {
    case 'list_tables': {
      const tables = await req<DbTable[]>(`depof_db_tables?select=id,name,columns,created_at&space_id=eq.${enc(a.space_id)}&order=created_at`);
      return { tables: tables.map(t => ({ name: t.name, columns: t.columns, created_at: t.created_at })), usage_in_site: 'En la web del espacio: await depof.db.list("tabla"), depof.db.add("tabla", {...}), depof.db.update("tabla", id, {...}), depof.db.remove("tabla", id).' };
    }
    case 'list_rows': {
      const t = await getTable(a.space_id, needTable());
      const offset = a.offset ?? 0; const limit = Math.min(a.limit ?? 100, 1000);
      const rows = await req<DbRow[]>(`depof_db_rows?select=*&table_id=eq.${enc(t.id)}&order=created_at&offset=${offset}&limit=${limit}`);
      return { table: t.name, columns: t.columns, rows: rows.map(flat), offset, next_offset: rows.length === limit ? offset + limit : null };
    }
    case 'create_table': {
      await requireEditor(a.space_id, a.user_name);
      const name = normalizeName(needTable());
      if (!NAME_RE.test(name)) throw new Error('Escribe un nombre para la tabla (letras, números o _).');
      const columns = cleanColumns(a.columns ?? []);
      const [t] = await req<DbTable[]>('depof_db_tables', { method: 'POST', body: JSON.stringify({ space_id: a.space_id, name, columns }) });
      return { created: true, table: t.name, columns: t.columns };
    }
    case 'update_columns': {
      await requireEditor(a.space_id, a.user_name);
      const t = await getTable(a.space_id, needTable());
      const columns = cleanColumns(a.columns ?? []);
      await req(`depof_db_tables?id=eq.${enc(t.id)}`, { method: 'PATCH', body: JSON.stringify({ columns }) });
      return { updated: true, table: t.name, columns, note: 'Los datos de columnas quitadas o renombradas siguen guardados en las filas, pero ya no se muestran.' };
    }
    case 'delete_table': {
      await requireEditor(a.space_id, a.user_name);
      const t = await getTable(a.space_id, needTable());
      if (a.confirm_table !== t.name) throw new Error(`Borrado no confirmado: confirm_table debe ser exactamente "${t.name}". Borra la tabla y todas sus filas, sin deshacer.`);
      await req(`depof_db_tables?id=eq.${enc(t.id)}&space_id=eq.${enc(a.space_id)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      return { deleted: true, table: t.name };
    }
    case 'insert_rows': {
      await requireEditor(a.space_id, a.user_name);
      const t = await getTable(a.space_id, needTable());
      const rows = a.rows ?? [];
      if (!rows.length) throw new Error('Falta rows: una lista de filas, por ejemplo [{"nombre":"Ana"}].');
      if (rows.length > MAX_ROWS_PER_CALL) throw new Error(`Máximo ${MAX_ROWS_PER_CALL} filas por llamada.`);
      const clean = rows.map(r => cleanRow(t, r, false));
      const inserted = await req<DbRow[]>('depof_db_rows', { method: 'POST', body: JSON.stringify(clean.map(data => ({ table_id: t.id, space_id: a.space_id, data }))) });
      return { inserted: inserted.length, rows: inserted.map(flat) };
    }
    case 'update_row': {
      await requireEditor(a.space_id, a.user_name);
      const t = await getTable(a.space_id, needTable());
      if (!a.row_id) throw new Error('Falta row_id.');
      const cur = await req<DbRow[]>(`depof_db_rows?select=*&id=eq.${enc(a.row_id)}&table_id=eq.${enc(t.id)}`);
      if (!cur[0]) throw new Error('Fila no encontrada en esta tabla.');
      const data = { ...cur[0].data, ...cleanRow(t, a.data ?? {}, true) };
      const [row] = await req<DbRow[]>(`depof_db_rows?id=eq.${enc(a.row_id)}&table_id=eq.${enc(t.id)}`, { method: 'PATCH', body: JSON.stringify({ data }) });
      return { updated: true, row: flat(row) };
    }
    case 'delete_rows': {
      await requireEditor(a.space_id, a.user_name);
      const t = await getTable(a.space_id, needTable());
      const ids = a.row_ids ?? [];
      if (!ids.length) throw new Error('Falta row_ids.');
      const deleted = await req<{ id: string }[]>(`depof_db_rows?id=in.(${ids.map(enc).join(',')})&table_id=eq.${enc(t.id)}&select=id`, { method: 'DELETE' });
      return { deleted: deleted.length };
    }
  }
}
