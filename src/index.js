#!/usr/bin/env node

import { Command } from 'commander';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));

import { registerSealCommand } from './commands/seal.js';
import { registerSyncCommand } from './commands/sync.js';
import { registerCheckCommand } from './commands/check.js';
import { registerStatusCommand } from './commands/status.js';
import { registerJournalCommand } from './commands/journal.js';
import { registerReceiptsCommand } from './commands/receipts.js';

const program = new Command();

program
  .name('dash-memory')
  .description('CLI for Dash Memory — seal, sync, check, and verify memory files on Dash Platform')
  .version(pkg.version);

registerSealCommand(program);
registerSyncCommand(program);
registerCheckCommand(program);
registerStatusCommand(program);
registerJournalCommand(program);
registerReceiptsCommand(program);

program.parse();
