// Copied from samluar2026-bit/depof src/lib/depofDb.ts (window.depof.db runtime for previews).
export const DEPOF_DB_REST = "https://gcvxwimitqytrracyjlt.supabase.co/rest/v1";
export const DEPOF_DB_KEY = "sb_publishable_QKh21pteda4AGgpd2Y3Kkw_1gfc_1rh";

export function dbRuntimeScript(spaceId: string) {
  const cfg = JSON.stringify({ rest: DEPOF_DB_REST, key: DEPOF_DB_KEY, space: spaceId });
  return `<script>
(() => {
  const C = ${cfg.replace(/</g, "\\u003c")};
  const ids = {};
  const call = async (path, init = {}) => {
    const r = await fetch(C.rest + "/" + path, { ...init, headers: { apikey: C.key, "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers || {}) } });
    const t = await r.text(); const b = t ? JSON.parse(t) : null;
    if (!r.ok) throw new Error((b && b.message) || ("Error " + r.status));
    return b;
  };
  const tableId = async (name) => {
    if (ids[name]) return ids[name];
    const t = await call("depof_db_tables?select=id&space_id=eq." + encodeURIComponent(C.space) + "&name=eq." + encodeURIComponent(name));
    if (!t || !t[0]) throw new Error('No existe la tabla "' + name + '". Créala en Base de datos.');
    return (ids[name] = t[0].id);
  };
  const flat = (r) => ({ ...(r.data || {}), id: r.id, created_at: r.created_at });
  window.depof = window.depof || {};
  window.depof.db = {
    async list(name) { const id = await tableId(name); return (await call("depof_db_rows?select=*&table_id=eq." + id + "&order=created_at&limit=1000")).map(flat); },
    async add(name, data) { const id = await tableId(name); const { id: _i, created_at: _c, ...clean } = data || {}; return flat((await call("depof_db_rows", { method: "POST", body: JSON.stringify({ table_id: id, space_id: C.space, data: clean }) }))[0]); },
    async update(name, rowId, data) { await tableId(name); const cur = await call("depof_db_rows?select=data&id=eq." + encodeURIComponent(rowId)); if (!cur[0]) throw new Error("Fila no encontrada"); const { id: _i, created_at: _c, ...clean } = data || {}; return flat((await call("depof_db_rows?id=eq." + encodeURIComponent(rowId), { method: "PATCH", body: JSON.stringify({ data: { ...cur[0].data, ...clean } }) }))[0]); },
    async remove(name, rowId) { await tableId(name); await call("depof_db_rows?id=eq." + encodeURIComponent(rowId), { method: "DELETE", headers: { Prefer: "return=minimal" } }); return true; },
  };
})();
</script>`;
}
