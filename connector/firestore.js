/*******************************************************
 *  THE DATABASE, AS YOU
 *  Every call carries your own login, so the same rules that protect
 *  the app apply here: it can only reach your data.
 *  There is no delete function on purpose.
 *******************************************************/
const DB = "projects/gymtracker-6ef97/databases/(default)/documents";
const API = "https://firestore.googleapis.com/v1/";

const enc = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  switch (typeof v) {
    case "string": return { stringValue: v };
    case "boolean": return { booleanValue: v };
    case "number": return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    default: return { mapValue: { fields: fields(v) } };
  }
};
const fields = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, enc(v)]));
const dec = (v) => {
  const [k, x] = Object.entries(v)[0];
  if (k === "integerValue" || k === "doubleValue") return Number(x);
  if (k === "arrayValue") return (x.values || []).map(dec);
  if (k === "mapValue") return decAll(x.fields);
  return k === "nullValue" ? null : x;
};
const decAll = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, dec(v)]));
const out = (d) => ({ id: d.name.split("/").pop(), updateTime: d.updateTime, data: decAll(d.fields) });

export function database({ uid, idToken }) {
  const root = `${DB}/users/${uid}`;
  async function call(path, init = {}) {
    const res = await fetch(API + path, { ...init, headers: { authorization: `Bearer ${idToken}`, "content-type": "application/json" } });
    if (res.ok) return res.json();
    const e = await res.json().catch(() => ({}));
    const status = (Array.isArray(e) ? e[0] : e)?.error?.status || String(res.status);
    if (res.status === 404 && status === "NOT_FOUND") return null;
    const err = new Error(status === "PERMISSION_DENIED" ? "GymLog's database rules refused that." : "GymLog's database didn't accept that. Try again.");
    err.status = status;
    throw err;
  }
  const at = (path) => `${root}/${path}`;
  return {
    async get(path) { const d = await call(at(path)); return d && out(d); },
    async list(collectionId, { from, to, orderBy, limit = 100 } = {}) {
      const filter = (op, v) => ({ fieldFilter: { field: { fieldPath: "date" }, op, value: { stringValue: v } } });
      const filters = [from && filter("GREATER_THAN_OR_EQUAL", from), to && filter("LESS_THAN_OR_EQUAL", to)].filter(Boolean);
      const rows = await call(`${root}:runQuery`, { method: "POST", body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId }], limit,
        ...(filters.length ? { where: { compositeFilter: { op: "AND", filters } } } : {}),
        ...(orderBy ? { orderBy: [{ field: { fieldPath: orderBy }, direction: "DESCENDING" }] } : {}),
      } }) });
      return rows.filter((r) => r.document).map((r) => out(r.document));
    },
    /* mode: "create" fails if it exists; "merge" only touches the fields given; "replace" needs the updateTime you read */
    write(path, data, { mode = "merge", updateTime, append } = {}) {
      const w = { update: { name: at(path), fields: fields(data) } };
      if (mode === "create") w.currentDocument = { exists: false };
      else {
        w.updateMask = { fieldPaths: Object.keys(data) };
        if (updateTime) w.currentDocument = { updateTime };
      }
      if (append) w.updateTransforms = Object.entries(append).map(([fieldPath, list]) => ({ fieldPath, appendMissingElements: { values: list.map(enc) } }));
      return call(`${DB}:commit`, { method: "POST", body: JSON.stringify({ writes: [w] }) });
    },
  };
}
