import type { Pair } from '../domain/catalog.ts'

export const progressText = {
  collection: ['攻略累计', 'Guide collection'],
  import: ['导入存档或备份', 'Import a save or backup'],
  files: [
    'persistent 读取游戏收集记录，.save 载入单个周目，JSON 可恢复攻略备份。',
    'Use persistent for game collection records, .save for one run, or JSON to restore a guide backup.',
  ],
  help: ['存档位置与备份说明', 'Save locations and backups'],
  backupScope: [
    '攻略备份包含累计收集、当前周目和已保存的跟随记录，可用上方入口导入。',
    'A guide backup includes your collection, current run and saved walkthroughs. Import it above to restore records.',
  ],
  management: ['恢复与管理记录', 'Restore and manage records'],
  adoptGallery: ['画廊核对依据将采用这份文件。', 'The guide will use this file to verify the gallery.'],
  continueScope: [
    '继续这次游戏会更新当前周目，并保留能与存档对齐的手记。',
    'Continuing updates the current run and keeps notes that match this save.',
  ],
  undoScope: [
    '导入后可撤销本次变更，前提是受影响的记录没有再次修改。',
    'You can undo this import until an affected record changes again.',
  ],
} satisfies Record<string, Pair>
