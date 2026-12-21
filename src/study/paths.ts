// Where the study keeps its data. All of it is git-ignored (it can hold player names).
import { join } from 'node:path';

export const DATA_DIR = 'study-data';
export const REPLAY_DIR = join(DATA_DIR, 'replays');
export const SUMMARY_DIR = join(DATA_DIR, 'summaries');
