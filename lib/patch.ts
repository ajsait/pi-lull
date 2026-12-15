// pi-lull - reload-safe method wrapping.
//
// Copyright (c) 2026 Alvi Sait. MIT License - see LICENSE.
//
// Pi has no public hooks for hiding tool rows or thinking, so Lull wraps a few
// prototype methods. Pi's original method is stored once per process; every load
// of Lull (startup, /reload, a package update) wraps that original again, so
// wrappers never stack and the newest code always runs.

type Method = (...args: never[]) => unknown;

const ORIGINALS = Symbol.for("pi-lull:originals");
const store = ((globalThis as unknown as Record<symbol, WeakMap<object, Map<string, Method>>>)[ORIGINALS] ??=
  new WeakMap());

/** Replace proto[name] with wrap(original), where original is Pi's own method. */
export function wrapMethod<F extends Method>(proto: object, name: string, wrap: (original: F) => F): void {
  let originals = store.get(proto);
  if (!originals) store.set(proto, (originals = new Map()));
  if (!originals.has(name)) {
    const current = (proto as Record<string, unknown>)[name];
    if (typeof current !== "function") throw new Error(`pi-lull requires ${proto.constructor?.name}.${name}`);
    originals.set(name, current as Method);
  }
  (proto as Record<string, unknown>)[name] = wrap(originals.get(name) as F);
}
