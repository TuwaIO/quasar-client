import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8');

// The chain libraries are optional peers: a page that shows QR codes only installs none of them, and one import of them
// in the main entry, of a type even, breaks its build
it('imports the chain libraries in the entries of the chains only', () => {
  const { peerDependenciesMeta } = JSON.parse(read('../package.json')) as { peerDependenciesMeta: object };
  const optional = Object.keys(peerDependenciesMeta);
  expect(optional).toContain('viem');
  const imports = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' })
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.tsx?$|^(evm|solana|testing)\//.test(path))
    .flatMap((path) =>
      [...read(path).matchAll(/(?:from |import\()'([^'.][^']*)'/g)].map(([, name]) => ({ path, name })),
    );
  expect(imports.length).toBeGreaterThan(100);
  expect(imports.filter(({ name }) => optional.some((peer) => name === peer || name.startsWith(`${peer}/`)))).toEqual(
    [],
  );
});
