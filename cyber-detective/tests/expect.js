// A tiny expect() on top of node:assert, so tests need no extra dependencies.
import assert from 'node:assert/strict';

function matchers(actual, negate = false) {
  const check = (pass, message) => {
    if (pass === negate) assert.fail(negate ? `Expected NOT: ${message}` : message);
  };
  const show = (v) => JSON.stringify(v);
  return {
    toBe: (e) => check(Object.is(actual, e), `expected ${show(actual)} to be ${show(e)}`),
    toEqual: (e) => {
      let pass = true;
      try {
        assert.deepStrictEqual(actual, e);
      } catch {
        pass = false;
      }
      check(pass, `expected ${show(actual)} to equal ${show(e)}`);
    },
    toHaveLength: (n) => check(actual.length === n, `expected length ${n}, got ${actual.length}: ${show(actual)}`),
    toContain: (s) => check(actual.includes(s), `expected ${show(actual)} to contain ${show(s)}`),
    toMatch: (re) => check(re.test(actual), `expected ${show(actual)} to match ${re}`),
    toBeNull: () => check(actual === null, `expected ${show(actual)} to be null`),
    toMatchObject: (o) =>
      check(
        Object.entries(o).every(([k, v]) => Object.is(actual[k], v)),
        `expected ${show(actual)} to match ${show(o)}`,
      ),
    toThrow: (Cls) => {
      let thrown = null;
      try {
        actual();
      } catch (e) {
        thrown = e;
      }
      check(!!thrown && (!Cls || thrown instanceof Cls), `expected function to throw ${Cls?.name ?? ''}`);
    },
  };
}

export function expect(actual) {
  return { ...matchers(actual), not: matchers(actual, true) };
}
