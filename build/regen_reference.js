/**
 * regen_reference.js — regenerate the derived data files from the source of truth.
 *
 * model.js DEFAULTS is authoritative. This script writes:
 *   data/assumptions_v5.json  — mirror of DEFAULTS (the Python engine reads this)
 *   data/js_reference.json    — audited JS output (Python + Excel validate against this)
 *
 * Run this FIRST after any change to model.js DEFAULTS, before rebuilding Excel or
 * reassembling the cockpit. See docs/METHODOLOGY.md for the full sequence.
 *
 * Usage:  node build/regen_reference.js
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "data");
const { simulate, DEFAULTS } = require(path.join(ROOT, "src", "model.js"));

// Scalars the Excel builders and parity checks depend on.
const SCALAR_KEYS = ["cacOm", "appsOwn", "appsOm", "poolOwn", "poolOm",
                     "bureauPerOwn", "bureauPerOm", "beCash", "beStat", "beOp"];

fs.writeFileSync(path.join(DATA, "assumptions_v5.json"), JSON.stringify(DEFAULTS, null, 2));

const r = simulate(DEFAULTS);
const out = {};
for (const k of Object.keys(r)) if (Array.isArray(r[k])) out[k] = r[k];
out._scalars = {};
for (const k of SCALAR_KEYS) out._scalars[k] = r[k];
fs.writeFileSync(path.join(DATA, "js_reference.json"), JSON.stringify(out));

const arrays = Object.keys(out).filter(k => k !== "_scalars").length;
console.log("regenerated data/assumptions_v5.json and data/js_reference.json");
console.log(`  arrays: ${arrays} | beCash=${r.beCash} beStat=${r.beStat} beOp=${r.beOp}` +
            ` | cumNI M36=P${(r.cum[35] / 1e6).toFixed(1)}m`);
