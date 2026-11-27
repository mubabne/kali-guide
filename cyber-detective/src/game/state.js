// Progress persistence in localStorage. Every access is guarded so the game
// still runs (without saving) in private windows or when storage is blocked.

import { buildWorld, PATHS } from './world.js';
import { VFS } from '../terminal/vfs.js';
import { addSeconds } from './logs.js';

const KEY = 'cyber-detective:save';
// Bump when the world data changes shape, so stale saved filesystems are not reused.
export const SAVE_VERSION = 1;

export const CASE_CLOCK_START = '2026-03-15 09:30:00';
const MAX_VIRTUAL_SECONDS = 6 * 3600;

export function freshState() {
  return {
    version: SAVE_VERSION,
    onboarded: false,
    mission: 0, // index into MISSIONS of the active mission
    solved: {}, // objectiveId -> true
    answers: {}, // objectiveId -> last submitted value
    attempts: {}, // objectiveId -> number of wrong submissions
    hints: {}, // missionId -> hints revealed
    debriefed: {}, // missionId -> true once the player continued past the debrief
    notes: '',
    shell: { cwd: PATHS.home, oldpwd: null, history: [] },
    fs: null,
    startedAt: Date.now(),
    completedAt: null,
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return freshState();
    const s = JSON.parse(raw);
    if (s.version !== SAVE_VERSION) return freshState();
    return { ...freshState(), ...s, shell: { ...freshState().shell, ...s.shell } };
  } catch {
    return freshState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function clearState() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** The virtual clock starts at 09:30 on 15 March and advances with real time (capped). */
export function makeClock(state) {
  return () => {
    const elapsed = Math.min(Math.floor((Date.now() - state.startedAt) / 1000), MAX_VIRTUAL_SECONDS);
    return addSeconds(CASE_CLOCK_START, Math.max(elapsed, 0));
  };
}

/** Build the VFS from the save (if it has one) or from the pristine world. */
export function makeVfs(state) {
  const root = state.fs ?? buildWorld();
  const vfs = new VFS(root, makeClock(state));
  return vfs;
}
