import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

// Generated (hidden) cases of numbered problems. runner/numbered-hidden.json keeps, per case, the recipe's
// { seed, args }, the SHA-256 of the generated input and of the expected output in normalizeOutput form, and that
// output's byte length. runner/case-gens/<number>.mjs regenerates the input; no input or output is stored.
// scripts/gen-hidden-cases.mjs writes the bank from the reference solutions, which never enter the image.
export const HIDDEN_MAX_CASES = 5;
export const HIDDEN_INPUT_BYTES = 1024 * 1024;
export const HIDDEN_PROBLEM_INPUT_BYTES = 4 * 1024 * 1024;
// Half the runner's 4 MiB hidden output cap, so whitespace-different correct output still fits.
export const HIDDEN_EXPECTED_BYTES = 2 * 1024 * 1024;
const CACHE_BYTES = 64 * 1024 * 1024;
const HEX = /^[a-f0-9]{64}$/;
const sha256 = text => createHash('sha256').update(text).digest('hex');
const isArgs = value => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.values(value).every(item => Number.isSafeInteger(item) || typeof item === 'string' || typeof item === 'boolean');

/** Generates every input of one recipe and checks the size limits; `entries` (from the bank) adds the hash check. */
export function generateInputs(recipe, cases, entries) {
  const inputs = cases.map(({ seed, args }) => recipe.generate({ seed, ...args }));
  let total = 0;
  inputs.forEach((input, index) => {
    if (typeof input !== 'string') throw new Error(`hidden case ${index + 1}: generate must return a string`);
    const bytes = Buffer.byteLength(input, 'utf8');
    if (bytes > HIDDEN_INPUT_BYTES) throw new Error(`hidden case ${index + 1}: input is ${bytes} bytes`);
    total += bytes;
    if (entries && sha256(input) !== entries[index].input) throw new Error(`hidden case ${index + 1}: input differs from the bank`);
  });
  if (total > HIDDEN_PROBLEM_INPUT_BYTES) throw new Error(`hidden inputs total ${total} bytes`);
  return inputs;
}

export async function loadRecipe(dir, number) {
  const recipe = await import(pathToFileURL(join(dir, `${number}.mjs`)).href);
  if (typeof recipe.generate !== 'function' || !Array.isArray(recipe.cases) || !recipe.cases.length ||
      recipe.cases.length > HIDDEN_MAX_CASES ||
      recipe.cases.some(entry => !Number.isSafeInteger(entry?.seed) || !isArgs(entry.args) || Object.keys(entry).length !== 2)) {
    throw new Error(`Invalid hidden case recipe ${number}`);
  }
  return recipe;
}

export async function loadHiddenCases(bankFile, recipeDir, numberedProblems) {
  const bank = JSON.parse(readFileSync(bankFile, 'utf8'));
  if (!bank || typeof bank !== 'object' || Array.isArray(bank)) throw new Error('Invalid hidden case bank');
  const problems = new Map();
  for (const [number, entries] of Object.entries(bank)) {
    const problem = numberedProblems[number];
    if (!/^[1-9]\d*$/.test(number) || !problem || (problem.compare !== undefined && typeof problem.compare !== 'string') ||
        !Array.isArray(entries) || !entries.length || entries.length > HIDDEN_MAX_CASES ||
        entries.some(entry => !entry || Object.keys(entry).length !== 5 || !HEX.test(entry.input) || !HEX.test(entry.sha256) ||
          !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || entry.bytes > HIDDEN_EXPECTED_BYTES)) {
      throw new Error(`Invalid hidden cases ${number}`);
    }
    const recipe = await loadRecipe(recipeDir, number);
    if (!isDeepStrictEqual(recipe.cases, entries.map(({ seed, args }) => ({ seed, args })))) {
      throw new Error(`Hidden case recipe ${number} differs from the bank (run scripts/gen-hidden-cases.mjs)`);
    }
    problems.set(Number(number), { recipe, entries });
  }
  // Inputs are generated on first use and kept while they fit the cache, least recently used dropped first.
  const cache = new Map();
  let cachedBytes = 0;
  return {
    numbers: () => [...problems.keys()],
    get(number) {
      const found = problems.get(number);
      if (!found) return undefined;
      return {
        cases: found.entries,
        inputs() {
          let inputs = cache.get(number);
          if (inputs) { cache.delete(number); cache.set(number, inputs); return inputs; }
          inputs = generateInputs(found.recipe, found.recipe.cases, found.entries);
          cache.set(number, inputs);
          cachedBytes += inputs.reduce((sum, input) => sum + Buffer.byteLength(input), 0);
          for (const [key, value] of cache) {
            if (cachedBytes <= CACHE_BYTES || key === number) break;
            cache.delete(key);
            cachedBytes -= value.reduce((sum, input) => sum + Buffer.byteLength(input), 0);
          }
          return inputs;
        },
      };
    },
  };
}
