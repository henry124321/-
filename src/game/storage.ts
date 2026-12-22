import type { MatchRecord, SavedPreferences } from './types';

const PREFS_KEY = 'pitch_master_prefs_v1';
const HISTORY_KEY = 'pitch_master_history_v1';

export const DEFAULT_PREFS: SavedPreferences = {
  homeTeamId: 'seoul',
  awayTeamId: 'madrid',
  difficulty: 'SEMI_PRO',
  durationSeconds: 180,
  formation: '2-3-1',
  stadiumTime: 'NIGHT',
  controlPreset: 'FIFA',
  muted: false,
};

const VALID_DIFFICULTIES = new Set(['ROOKIE', 'SEMI_PRO', 'WORLD_CLASS', 'LEGEND']);
const VALID_FORMATIONS = new Set(['2-3-1', '3-2-1', '2-2-2']);
const VALID_STADIUM_TIMES = new Set(['NIGHT', 'DAY']);
const VALID_PRESETS = new Set(['FIFA', 'WASD']);
const VALID_DURATIONS = new Set([120, 180, 300]);

export function loadPreferences(): SavedPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<SavedPreferences>;
    return {
      homeTeamId:
        typeof parsed.homeTeamId === 'string' && parsed.homeTeamId
          ? parsed.homeTeamId
          : DEFAULT_PREFS.homeTeamId,
      awayTeamId:
        typeof parsed.awayTeamId === 'string' && parsed.awayTeamId
          ? parsed.awayTeamId
          : DEFAULT_PREFS.awayTeamId,
      difficulty:
        typeof parsed.difficulty === 'string' && VALID_DIFFICULTIES.has(parsed.difficulty)
          ? (parsed.difficulty as SavedPreferences['difficulty'])
          : DEFAULT_PREFS.difficulty,
      durationSeconds:
        typeof parsed.durationSeconds === 'number' && VALID_DURATIONS.has(parsed.durationSeconds)
          ? parsed.durationSeconds
          : DEFAULT_PREFS.durationSeconds,
      formation:
        typeof parsed.formation === 'string' && VALID_FORMATIONS.has(parsed.formation)
          ? (parsed.formation as SavedPreferences['formation'])
          : DEFAULT_PREFS.formation,
      stadiumTime:
        typeof parsed.stadiumTime === 'string' && VALID_STADIUM_TIMES.has(parsed.stadiumTime)
          ? (parsed.stadiumTime as SavedPreferences['stadiumTime'])
          : DEFAULT_PREFS.stadiumTime,
      controlPreset:
        typeof parsed.controlPreset === 'string' && VALID_PRESETS.has(parsed.controlPreset)
          ? (parsed.controlPreset as SavedPreferences['controlPreset'])
          : DEFAULT_PREFS.controlPreset,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_PREFS.muted,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePreferences(prefs: SavedPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota errors
  }
}

export function loadMatchHistory(): MatchRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

export function appendMatchRecord(record: MatchRecord): MatchRecord[] {
  const list = [record, ...loadMatchHistory()].slice(0, 20);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
  return list;
}

export function clearMatchHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // ignore
  }
}
