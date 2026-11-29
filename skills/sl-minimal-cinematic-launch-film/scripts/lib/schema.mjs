// JSON Schema validation (Draft 2020-12) against the published contracts in spec/.
// The schemas are the single source of truth; they forbid unknown fields (unevaluatedProperties).
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { join } from "node:path";
import { readJSON, SPEC } from "./util.mjs";

let ajv;
const compiled = {};
function get(name) {
  if (!ajv) {
    ajv = new Ajv2020({ allErrors: true, strict: false, useDefaults: false, verbose: true, logger: false });
    addFormats(ajv);
  }
  compiled[name] ??= ajv.compile(readJSON(join(SPEC, `${name}.schema.json`)));
  return compiled[name];
}

/** JSON pointer → value ("" is the root). */
function at(root, pointer) {
  let v = root;
  for (const raw of pointer.split("/").slice(1)) {
    if (v == null) return undefined;
    v = v[raw.replace(/~1/g, "/").replace(/~0/g, "~")];
  }
  return v;
}

/**
 * oneOf unions whose branches are told apart by a constant `type` or `kind` (shots, ui_shot sources …): Ajv reports
 * every branch's complaints, so one wrong value in a montage item came out as 19 lines about properties of other shot
 * types. For each such union keep only the branch the data names; when it names none, say which values are allowed.
 * Needs Ajv's verbose errors: schemaPath is relative to the schema resource a $ref entered, so branch membership is
 * decided by schema object identity (the error's parentSchema found at that path under the union's own schema).
 * @returns { keep(e) → boolean, extra[] } — extra: replacement messages for unions whose tag matches no branch
 */
function discriminate(errs) {
  const unions = [];
  for (const e of errs) {
    if (e.keyword !== "oneOf" || !Array.isArray(e.schema) || !e.data || typeof e.data !== "object") continue;
    const branches = e.schema;
    const tag = ["type", "kind"].find((k) => branches.every((b) => b?.properties?.[k]?.const !== undefined));
    if (!tag) continue;
    const index = branches.findIndex((b) => b.properties[tag].const === e.data[tag]);
    const declared = new Set(index >= 0 ? Object.keys(branches[index].properties ?? {}) : []);
    unions.push({ path: e.instancePath, root: e.parentSchema, base: e.schemaPath.replace(/^#/, ""), tag, index, declared, allowed: branches.map((b) => b.properties[tag].const), value: e.data });
  }
  const inside = (e, u) => e.instancePath === u.path || e.instancePath.startsWith(`${u.path}/`);
  /** branch number of union u that error e comes from, or null when e is not raised inside one of u's branches */
  const branchOf = (e, u) => {
    const p = e.schemaPath.replace(/^#/, "");
    if (!p.startsWith(`${u.base}/`)) return null;
    const parent = p.slice(0, p.lastIndexOf("/"));
    if (at(u.root, parent) !== e.parentSchema) return null; // same relative path, but in another schema resource
    return +p.slice(u.base.length + 1).split("/")[0];
  };
  const keep = (e) => {
    for (const u of unions) {
      if (!inside(e, u)) continue;
      const k = branchOf(e, u);
      if (k != null) { if (k !== u.index) return false; continue; }
      if (e.keyword === "unevaluatedProperties" && e.instancePath === u.path) {
        // "unevaluated" only because its branch failed, or because no branch matched the tag at all
        if (u.index < 0 || u.declared.has(e.params?.unevaluatedProperty)) return false;
      } else if (e.instancePath !== u.path) {
        // a shared definition ($ref) reached through some branch: keep it only under a property the named branch has
        const prop = e.instancePath.slice(u.path.length + 1).split("/")[0];
        if (!u.declared.has(prop)) return false;
      }
    }
    return true;
  };
  const extra = unions.filter((u) => u.index < 0).map((u) => `${u.path || "/"}/${u.tag} must be one of: ${u.allowed.join(", ")} (got ${JSON.stringify(u.value[u.tag] ?? null)})`);
  return { keep, extra };
}

/** "/shots/22/items/1/beats" → " (shot s23, montage)" for storyboard paths. */
function shotLabel(data, path) {
  const m = /^\/shots\/(\d+)(\/|$)/.exec(path);
  const s = m && data?.shots?.[+m[1]];
  return s && typeof s === "object" ? ` (shot ${s.id ?? `#${m[1]}`}${s.type ? `, ${s.type}` : ""})` : "";
}

/** @returns {string[]} human-readable error messages (empty = valid) */
export function schemaErrors(name, data) {
  const v = get(name);
  if (v(data)) return [];
  const errs = v.errors ?? [];
  const { keep, extra } = discriminate(errs);
  const seen = new Set();
  const out = [...extra];
  for (const e of errs) {
    if (e.keyword === "oneOf" || e.keyword === "anyOf" || e.keyword === "if") continue;
    if (e.keyword === "const" && /\/(type|kind)$/.test(e.instancePath)) continue;
    if (!keep(e)) continue;
    const detail = e.params?.unevaluatedProperty ?? e.params?.additionalProperty;
    const allowed = e.keyword === "enum" ? `: ${e.params.allowedValues.join(", ")}` : "";
    const text = e.keyword === "not" && e.schema?.required ? `must not have ${e.schema.required.join(", ")}` : e.message;
    const msg = `${e.instancePath || "/"} ${text}${detail ? `: ${detail}` : ""}${allowed}${shotLabel(data, e.instancePath)}`;
    if (!seen.has(msg)) { seen.add(msg); out.push(msg); }
  }
  return out.length ? out : errs.map((e) => `${e.instancePath || "/"} ${e.message}`);
}
