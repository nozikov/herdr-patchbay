import { test } from 'node:test';

const OWN_ENV = (name) => name.startsWith('QUALITY_') || name.startsWith('GIT_');

export async function pristine(run) {
  const saved = Object.fromEntries(Object.entries(process.env).filter(([name]) => OWN_ENV(name)));
  for (const name of Object.keys(saved)) delete process.env[name];
  try { return await run(); } finally {
    for (const name of Object.keys(process.env)) if (OWN_ENV(name)) delete process.env[name];
    Object.assign(process.env, saved);
  }
}

export const envForIndependentTestRun = () => {
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  return env;
};

export const fixture = (name, run) => test(name, () => pristine(run));
