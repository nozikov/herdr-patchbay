import { squash } from "./arrival.js";

const HASH_SEEDS = [0xdeadbeef, 0x41c6ce57];
const HASH_STEPS = [2654435761, 1597334677];
const BASE = 36;

function hashOf(text, seed, step) {
  let h = seed;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), step);
    h ^= h >>> 15;
  }
  return (h >>> 0).toString(BASE);
}

export function letterKey(text) {
  const words = squash(text);
  return HASH_SEEDS.map((seed, i) => hashOf(words, seed, HASH_STEPS[i])).join("-");
}
