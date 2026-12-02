/* Data-only checkpoints shared by the server engine and its browser renderer.
 * No constructors are run while restoring a checkpoint; no code comes from JSON.
 */
(function (root) {
 'use strict';
 const FORMAT = 'kn-object-graph-v1';
 const CHECKPOINT_FORMAT = 'kn-game-checkpoint-v1';
 const blocked = new Set(['__proto__', 'prototype', 'constructor']);
 const typedNames = new Set(['Uint8Array', 'Uint16Array', 'Uint32Array', 'Int8Array', 'Int16Array', 'Int32Array', 'Float32Array', 'Float64Array']);
 const maxNodes = 250000;
 const fail = () => { throw new Error('Checkpoint game không hợp lệ.'); };
 // This is the exact stateful PRNG algorithm used by EconomySim. It is only a
 // prototype for restored rng objects; its state is restored from the checkpoint.
 class StateRNG {
  next() { let x = this.seed += 0x6D2B79F5; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }
  int(min, max) { return min + Math.floor(this.next() * (max - min + 1)); }
  choose(values) { return values[Math.floor(this.next() * values.length)]; }
  chance(value) { return this.next() < value; }
 }

 function encode(value, prototypes = {}) {
  const nodes = [], ids = new Map();
  function item(input, depth) {
   if (depth > 120) fail();
   if (input === undefined) return { p: 'undefined' };
   if (input === null || typeof input === 'string' || typeof input === 'boolean') return input;
   if (typeof input === 'number') {
    if (Number.isNaN(input)) throw new Error('Engine sinh giá trị NaN; checkpoint chưa được lưu.');
    return Number.isFinite(input) ? input : { p: input > 0 ? 'infinity' : '-infinity' };
   }
   if (typeof input !== 'object') fail();
   if (ids.has(input)) return { r: ids.get(input) };
   const index = nodes.length;
   if (index >= maxNodes) throw new Error('Checkpoint vượt giới hạn số đối tượng.');
   ids.set(input, index); nodes.push(null);
   const tag = Object.prototype.toString.call(input).slice(8, -1);
   let node;
   if (Array.isArray(input)) node = { t: 'Array', v: Array.from(input, (entry) => item(entry, depth + 1)) };
   else if (tag === 'Map') node = { t: 'Map', v: Array.from(input, ([key, entry]) => [item(key, depth + 1), item(entry, depth + 1)]) };
   else if (tag === 'Set') node = { t: 'Set', v: Array.from(input, (entry) => item(entry, depth + 1)) };
   else if (typedNames.has(tag)) node = { t: tag, v: Array.from(input) };
   else if (tag === 'Object') {
    const prototype = Object.getPrototypeOf(input);
    const type = Object.entries(prototypes).find(([, candidate]) => candidate === prototype)?.[0] || 'Object';
    if (type === 'Object' && prototype !== null && prototype.constructor?.name !== 'Object') fail();
    const values = [];
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(input))) {
     if (blocked.has(key) || !('value' in descriptor)) fail();
     if (!descriptor.enumerable) continue;
     // createPlayEconomy installs this known closure. hydrateRun rebuilds it.
     if (type === 'EconomySim' && key === 'checkZeroCapitalBankruptcy' && typeof descriptor.value === 'function') continue;
     values.push([key, item(descriptor.value, depth + 1)]);
    }
    node = { t: type, v: values };
   } else fail();
   nodes[index] = node;
   return { r: index };
  }
  const start = item(value, 0);
  return { format: FORMAT, root: start, nodes };
 }

 function decode(graph, prototypes = {}) {
  if (!graph || graph.format !== FORMAT || !Array.isArray(graph.nodes) || graph.nodes.length > maxNodes) fail();
  const nodes = graph.nodes.map((node) => {
   if (!node || typeof node.t !== 'string' || !Array.isArray(node.v)) fail();
   if (node.t === 'Array') return [];
   if (node.t === 'Map') return new Map();
   if (node.t === 'Set') return new Set();
   if (typedNames.has(node.t)) {
    if (node.v.length > 1000000 || node.v.some((value) => typeof value !== 'number' || !Number.isFinite(value))) fail();
    const ctor = root[node.t] || globalThis[node.t];
    return new ctor(node.v);
   }
   if (node.t === 'Object') return {};
   if (!Object.hasOwn(prototypes, node.t) || !prototypes[node.t]) fail();
   return Object.create(prototypes[node.t]);
  });
  function item(value) {
   if (value === null || typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return value;
   if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 1) fail();
   if (Object.hasOwn(value, 'r')) {
    if (!Number.isInteger(value.r) || value.r < 0 || value.r >= nodes.length) fail();
    return nodes[value.r];
   }
   if (value.p === 'undefined') return undefined;
   if (value.p === 'infinity') return Infinity;
   if (value.p === '-infinity') return -Infinity;
   fail();
  }
  graph.nodes.forEach((source, index) => {
   const target = nodes[index];
   if (typedNames.has(source.t)) return;
   if (source.t === 'Array') { for (const value of source.v) target.push(item(value)); return; }
   if (source.t === 'Set') { for (const value of source.v) target.add(item(value)); return; }
   for (const pair of source.v) {
    if (!Array.isArray(pair) || pair.length !== 2) fail();
    if (source.t === 'Map') target.set(item(pair[0]), item(pair[1]));
    else {
     if (typeof pair[0] !== 'string' || blocked.has(pair[0]) || Object.hasOwn(target, pair[0])) fail();
     Object.defineProperty(target, pair[0], { value: item(pair[1]), enumerable: true, configurable: true, writable: true });
    }
   }
  });
  return item(graph.root);
 }

 function attachPlayGuard(run, host) {
  if (!run || !run.world || !run.player || run.world.owners?.[0] !== run.player || run.world.ownerById?.get('user') !== run.player) fail();
  const world = run.world, player = run.player;
  const base = host.EconomySim.prototype.checkZeroCapitalBankruptcy;
  world.checkZeroCapitalBankruptcy = () => {
   const waiting = player.cash === 0 && !player.bankDebt && !player.lots.length;
   if (waiting) player.bankrupt = true;
   try { base.call(world); } finally { if (waiting) player.bankrupt = false; }
  };
  return run;
 }

 function hydrateRun(checkpoint, host = root) {
  if (!checkpoint || checkpoint.format !== CHECKPOINT_FORMAT || checkpoint.engineVersion !== 1 || !checkpoint.profile) fail();
  if (!host.EconomySim || !host.ECON_LAND?.LandGrid) fail();
  const run = decode(checkpoint.graph, {
   EconomySim: host.EconomySim.prototype,
   LandGrid: host.ECON_LAND.LandGrid.prototype,
   RNG: host.KNEconomyRNG?.prototype || StateRNG.prototype,
  });
  return attachPlayGuard(run, host);
 }

 function checkpointRun(run, profile, host = root) {
  return {
   format: CHECKPOINT_FORMAT, engineVersion: 1, profile,
   graph: encode(run, { EconomySim: host.EconomySim.prototype, LandGrid: host.ECON_LAND.LandGrid.prototype, RNG: Object.getPrototypeOf(run.world.rng) }),
  };
 }

 root.KNStateCodec = Object.freeze({ encode, decode, hydrateRun, checkpointRun });
})(typeof window === 'undefined' ? globalThis : window);
