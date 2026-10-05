/**
 * Installer migration: retire Cursor's duplicate commands/ surface (#2644).
 *
 * Cursor discovers MSD skills as slash-menu entries while also keeping them
 * model-invocable. Older MSD releases installed the same workflows again as
 * commands/msd-*.md, so every action appeared twice. The skills remain the
 * sole workflow surface; this migration removes only old command files proven
 * managed by msd-file-manifest.json. Modified files are backed up first and
 * unmanifested files are preserved.
 */

import fs from 'node:fs';
import path from 'node:path';

interface ClassifiedArtifact {
  classification: string;
}

interface MigrationAction {
  type: 'remove-managed' | 'backup-and-remove';
  relPath: string;
  reason: string;
  ownershipEvidence: string;
}

interface MigrationPlanContext {
  configDir: string;
  classifyArtifact(relPath: string): ClassifiedArtifact;
}

const COMMANDS_DIR = 'commands';
const REASON =
  'Cursor exposes skills directly in the slash menu; the parallel command file duplicated the same MSD action (#2644)';
const OWNERSHIP_EVIDENCE =
  'pre-#2644 Cursor installs record commands/msd-*.md in msd-file-manifest.json';

const migration = {
  id: '2026-07-29-cursor-retire-commands-surface',
  title: 'Retire Cursor duplicate commands surface',
  description:
    'Remove manifest-managed Cursor commands/msd-*.md files now that skills are the single slash-menu and model-invocation surface.',
  introducedIn: '1.8.1',
  runtimes: ['cursor'],
  scopes: ['global', 'local'],
  destructive: true,
  plan: (ctx: MigrationPlanContext): MigrationAction[] => {
    const commandsDir = path.join(ctx.configDir, COMMANDS_DIR);
    let entries: fs.Dirent[];
    try {
      if (!fs.existsSync(commandsDir) || fs.lstatSync(commandsDir).isSymbolicLink()) return [];
      entries = fs.readdirSync(commandsDir, { withFileTypes: true });
    } catch {
      return [];
    }

    const actions: MigrationAction[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.startsWith('msd-') || !entry.name.endsWith('.md')) continue;
      const relPath = path.posix.join(COMMANDS_DIR, entry.name);
      const artifact = ctx.classifyArtifact(relPath);
      if (artifact.classification === 'managed-pristine') {
        actions.push({ type: 'remove-managed', relPath, reason: REASON, ownershipEvidence: OWNERSHIP_EVIDENCE });
      } else if (artifact.classification === 'managed-modified') {
        actions.push({ type: 'backup-and-remove', relPath, reason: REASON, ownershipEvidence: OWNERSHIP_EVIDENCE });
      }
    }
    return actions;
  },
};

export = migration;
