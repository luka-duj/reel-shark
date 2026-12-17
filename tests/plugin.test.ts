import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(file, 'utf8');
const json = (file: string) => JSON.parse(read(file));
const plugin = 'plugins/reel-shark';
const skills = join(plugin, 'skills');

describe('ReelShark distribution', () => {
  it('ships one skill tree and the same release metadata for both hosts', () => {
    const pkg = json('package.json');
    const codex = json('.agents/plugins/marketplace.json');
    const claude = json('.claude-plugin/marketplace.json');
    expect(codex.plugins[0].source.path).toBe(`./${plugin}`);
    expect(claude.plugins[0].source).toBe(`./${plugin}`);
    for (const marketplace of [codex, claude]) {
      expect(marketplace.name).toBe('reel-shark');
      expect(marketplace.plugins[0].name).toBe('reel-shark');
    }
    for (const path of ['plugin.json', '.claude-plugin/plugin.json']) {
      expect(json(join(plugin, path))).toMatchObject({
        name: 'reel-shark',
        version: pkg.version,
        license: pkg.license,
        repository: pkg.repository,
      });
    }
  });

  it('keeps instructions and their relative references available after installation', () => {
    const names = readdirSync(skills);
    expect(names).toHaveLength(11);
    for (const name of names) {
      const body = read(join(skills, name, 'SKILL.md'));
      expect(body.replaceAll('\r\n', '\n')).toContain(`---\nname: ${name}\ndescription: `);
    }
    for (const file of readdirSync(skills, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.md')) continue;
      const path = join(skills, file);
      for (const [, link] of read(path).matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
        if (link.startsWith('https://')) continue;
        const target = resolve(dirname(path), link);
        expect(target.startsWith(resolve(plugin) + sep), link).toBe(true);
        expect(existsSync(target), link).toBe(true);
      }
    }
  });
});
