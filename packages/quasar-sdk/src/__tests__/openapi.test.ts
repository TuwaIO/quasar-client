import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import YAML from 'yaml';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const TSX_BIN = join(REPO_ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'tsx.cmd' : 'tsx');

let tempDir: string;
let rawYaml: string;
let spec: { info?: { description?: string }; paths?: Record<string, Record<string, unknown>> };

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'quasar-openapi-test-'));
  const outputPath = join(tempDir, 'quasar-openapi.yaml');
  execFileSync(TSX_BIN, [join(REPO_ROOT, 'scripts', 'generate-openapi.ts'), outputPath], {
    cwd: REPO_ROOT,
    stdio: 'pipe',
  });
  rawYaml = readFileSync(outputPath, 'utf8');
  spec = YAML.parse(rawYaml);
});

afterAll(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
});

describe('generated Quasar OpenAPI specification', () => {
  // Quasar ignores the former PAYMENTS_ENABLED flag and reads PAYMENTS_MODE (on | admin | off).
  it('documents PAYMENTS_MODE instead of the ignored PAYMENTS_ENABLED variable', () => {
    expect(rawYaml.includes('PAYMENTS_ENABLED')).toBe(false);
    expect(spec.info?.description).toContain('PAYMENTS_MODE=on');
    expect(spec.info?.description).toContain('PAYMENTS_MODE=admin');
  });
});
