import {
  ChevronLeft,
  ChevronRight,
  Globe,
  History,
  Keyboard,
  Play,
  Trash2,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { DIFFICULTY_TUNING } from '../game/constants';
import { TEAMS, getTeamById } from '../game/teams';
import type {
  ControlPreset,
  Difficulty,
  FormationId,
  GameMode,
  MatchConfig,
  MatchRecord,
  StadiumTime,
} from '../game/types';
import { TeamJersey } from './TeamJersey';

interface TitleScreenProps {
  config: MatchConfig;
  muted: boolean;
  history: MatchRecord[];
  onChangeConfig: (next: MatchConfig) => void;
  onStartMatch: () => void;
  onStartPenalties: () => void;
  onOpenOnline: () => void;
  onToggleMute: () => void;
  onOpenControls: () => void;
  onClearHistory: () => void;
}

export function TitleScreen({
  config,
  muted,
  history,
  onChangeConfig,
  onStartMatch,
  onStartPenalties,
  onOpenOnline,
  onToggleMute,
  onOpenControls,
  onClearHistory,
}: TitleScreenProps) {
  const [showHistory, setShowHistory] = useState(false);

  const homeTeam = getTeamById(config.homeTeamId);
  const awayTeam = getTeamById(config.awayTeamId);

  const cycleTeam = (side: 'home' | 'away', dir: 1 | -1) => {
    const currentId = side === 'home' ? config.homeTeamId : config.awayTeamId;
    const otherId = side === 'home' ? config.awayTeamId : config.homeTeamId;
    let idx = TEAMS.findIndex((t) => t.id === currentId);
    for (let step = 0; step < TEAMS.length; step++) {
      idx = (idx + dir + TEAMS.length) % TEAMS.length;
      if (TEAMS[idx].id !== otherId) {
        onChangeConfig({
          ...config,
          [side === 'home' ? 'homeTeamId' : 'awayTeamId']: TEAMS[idx].id,
        });
        return;
      }
    }
  };

  const wins = history.filter((h) => h.result === 'WIN').length;
  const draws = history.filter((h) => h.result === 'DRAW').length;
  const losses = history.filter((h) => h.result === 'LOSS').length;

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between bg-gradient-to-b from-slate-950/75 via-slate-950/55 to-slate-950/88 p-5 md:p-8 overflow-y-auto">
      {/* Top 3-zone clean header */}
      <header className="flex items-center justify-between gap-4 max-w-6xl w-full mx-auto">
        <div className="font-display font-extrabold italic tracking-wide text-2xl md:text-3xl text-white whitespace-nowrap shrink-0">
          피치 마스터
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onOpenControls}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 hover:text-white bg-slate-900/70 hover:bg-slate-800/80 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Keyboard className="w-4 h-4" />
            <span>조작법</span>
          </button>
          <button
            onClick={() => setShowHistory(true)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 hover:text-white bg-slate-900/70 hover:bg-slate-800/80 border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <History className="w-4 h-4" />
            <span>전적</span>
          </button>
          <button
            onClick={onToggleMute}
            aria-label={muted ? '소리 켜기' : '음소거'}
            className="p-2 text-slate-200 hover:text-white bg-slate-900/70 hover:bg-slate-800/80 border border-white/10 rounded-lg transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Main Matchday Setup */}
      <main className="w-full max-w-4xl mx-auto my-auto py-4">
        <div className="text-center mb-5">
          <h1 className="font-display font-extrabold italic text-4xl sm:text-5xl md:text-6xl tracking-tight text-white drop-shadow-md">
            매치데이 킥오프
          </h1>
          <p className="mt-1.5 text-sm text-slate-200/90">
            7 vs 7 실시간 브로드캐스트 축구 · 스루패스 · 감아차기 · 승부차기
          </p>
        </div>

        {/* Team Picker Face-Off */}
        <div className="bg-slate-950/78 backdrop-blur-md border border-white/12 rounded-2xl p-5 md:p-7 shadow-2xl">
          <div className="grid grid-cols-1 md:grid-cols-11 items-center gap-5 pb-6 border-b border-white/10">
            {/* Home Team */}
            <div className="md:col-span-5 flex items-center justify-between gap-2">
              <button
                onClick={() => cycleTeam('home', -1)}
                aria-label="이전 홈 팀"
                className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <div className="flex flex-col items-center text-center flex-1 min-w-0">
                <span className="text-xs font-medium text-lime-300 mb-1">
                  홈 · 1P
                </span>
                <TeamJersey team={homeTeam} size={74} />
                <div className="mt-2 font-bold text-lg text-white truncate max-w-full">
                  {homeTeam.name}
                </div>
                <div className="mt-0.5 text-xs text-slate-300 tabular-nums flex items-center gap-1.5">
                  <span className="font-display font-bold text-sm text-white">OVR {homeTeam.ovr}</span>
                  <span aria-hidden="true">·</span>
                  <span>공 {homeTeam.attack}</span>
                  <span aria-hidden="true">·</span>
                  <span>미 {homeTeam.midfield}</span>
                  <span aria-hidden="true">·</span>
                  <span>수 {homeTeam.defense}</span>
                </div>
              </div>
              <button
                onClick={() => cycleTeam('home', 1)}
                aria-label="다음 홈 팀"
                className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </div>

            {/* Center VS */}
            <div className="md:col-span-1 flex items-center justify-center">
              <span className="font-display font-extrabold italic text-3xl text-slate-400">
                VS
              </span>
            </div>

            {/* Away Team */}
            <div className="md:col-span-5 flex items-center justify-between gap-2">
              <button
                onClick={() => cycleTeam('away', -1)}
                aria-label="이전 원정 팀"
                className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <div className="flex flex-col items-center text-center flex-1 min-w-0">
                <span className="text-xs font-medium text-sky-300 mb-1">
                  원정 · {config.mode === '2P' ? '2P' : 'AI'}
                </span>
                <TeamJersey team={awayTeam} size={74} />
                <div className="mt-2 font-bold text-lg text-white truncate max-w-full">
                  {awayTeam.name}
                </div>
                <div className="mt-0.5 text-xs text-slate-300 tabular-nums flex items-center gap-1.5">
                  <span className="font-display font-bold text-sm text-white">OVR {awayTeam.ovr}</span>
                  <span aria-hidden="true">·</span>
                  <span>공 {awayTeam.attack}</span>
                  <span aria-hidden="true">·</span>
                  <span>미 {awayTeam.midfield}</span>
                  <span aria-hidden="true">·</span>
                  <span>수 {awayTeam.defense}</span>
                </div>
              </div>
              <button
                onClick={() => cycleTeam('away', 1)}
                aria-label="다음 원정 팀"
                className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </div>
          </div>

          {/* Match Options Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 py-5 border-b border-white/10 text-xs">
            {/* Mode */}
            <div>
              <div className="text-slate-400 mb-1.5">모드</div>
              <div className="flex p-0.5 bg-slate-900 rounded-lg">
                {(['1P', '2P'] as GameMode[]).map((m) => (
                  <button
                    key={m}
                    onClick={() => onChangeConfig({ ...config, mode: m })}
                    className={`flex-1 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      config.mode === m
                        ? 'bg-white text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {m === '1P' ? '1인' : '2인'}
                  </button>
                ))}
              </div>
            </div>

            {/* Difficulty */}
            <div className={config.mode === '2P' ? 'opacity-40 pointer-events-none' : ''}>
              <div className="text-slate-400 mb-1.5">난이도</div>
              <select
                value={config.difficulty}
                onChange={(e) =>
                  onChangeConfig({ ...config, difficulty: e.target.value as Difficulty })
                }
                aria-label="난이도 선택"
                className="w-full py-1.5 px-2.5 bg-slate-900 border border-white/10 rounded-lg text-white font-medium focus:outline-none focus:border-lime-400 cursor-pointer"
              >
                {(Object.keys(DIFFICULTY_TUNING) as Difficulty[]).map((d) => (
                  <option key={d} value={d} className="bg-slate-900 text-white">
                    {DIFFICULTY_TUNING[d].label}
                  </option>
                ))}
              </select>
            </div>

            {/* Duration */}
            <div>
              <div className="text-slate-400 mb-1.5">경기 시간</div>
              <div className="flex p-0.5 bg-slate-900 rounded-lg">
                {[120, 180, 300].map((sec) => (
                  <button
                    key={sec}
                    onClick={() => onChangeConfig({ ...config, durationSeconds: sec })}
                    className={`flex-1 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      config.durationSeconds === sec
                        ? 'bg-white text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {sec / 60}분
                  </button>
                ))}
              </div>
            </div>

            {/* Formation */}
            <div>
              <div className="text-slate-400 mb-1.5">포메이션</div>
              <select
                value={config.formation}
                onChange={(e) =>
                  onChangeConfig({ ...config, formation: e.target.value as FormationId })
                }
                aria-label="포메이션 선택"
                className="w-full py-1.5 px-2.5 bg-slate-900 border border-white/10 rounded-lg text-white font-medium focus:outline-none focus:border-lime-400 cursor-pointer tabular-nums"
              >
                {(['2-3-1', '3-2-1', '2-2-2'] as FormationId[]).map((f) => (
                  <option key={f} value={f} className="bg-slate-900 text-white">
                    {f}
                  </option>
                ))}
              </select>
            </div>

            {/* Stadium time */}
            <div>
              <div className="text-slate-400 mb-1.5">경기장 조명</div>
              <div className="flex p-0.5 bg-slate-900 rounded-lg">
                {(['NIGHT', 'DAY'] as StadiumTime[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => onChangeConfig({ ...config, stadiumTime: t })}
                    className={`flex-1 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      config.stadiumTime === t
                        ? 'bg-white text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {t === 'NIGHT' ? '야간' : '주간'}
                  </button>
                ))}
              </div>
            </div>

            {/* Control preset */}
            <div>
              <div className="text-slate-400 mb-1.5">조작 키</div>
              <div className="flex p-0.5 bg-slate-900 rounded-lg">
                {(['FIFA', 'WASD'] as ControlPreset[]).map((c) => (
                  <button
                    key={c}
                    onClick={() => onChangeConfig({ ...config, controlPreset: c })}
                    className={`flex-1 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      config.controlPreset === c
                        ? 'bg-white text-slate-950 font-bold'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {c === 'FIFA' ? '피파' : 'WASD'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Primary Kickoff Action */}
          <div className="pt-5 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={onStartMatch}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-10 py-3.5 bg-lime-400 hover:bg-lime-300 text-slate-950 font-display font-extrabold text-xl tracking-wide rounded-xl shadow-lg shadow-lime-400/20 transition-all hover:scale-[1.02] active:scale-[0.99] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Play className="w-5 h-5 fill-slate-950" />
              <span>킥오프</span>
            </button>
            <button
              onClick={onOpenOnline}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-7 py-3.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-display font-extrabold text-lg tracking-wide rounded-xl shadow-lg shadow-sky-500/20 transition-all hover:scale-[1.02] active:scale-[0.99] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Globe className="w-5 h-5" />
              <span>온라인 1대1</span>
            </button>
            <button
              onClick={onStartPenalties}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3.5 bg-slate-800/90 hover:bg-slate-700/90 border border-white/12 text-white font-semibold text-sm rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trophy className="w-4 h-4 text-amber-300" />
              <span>승부차기 바로 하기</span>
            </button>
          </div>
        </div>
      </main>

      {/* Bottom quiet single-line key guide */}
      <footer className="text-center text-xs text-slate-300/85 max-w-4xl mx-auto">
        {config.controlPreset === 'FIFA'
          ? '방향키 이동 · S 패스/전환 · W 스루패스 · D 슛/태클 · A 크로스/슬라이딩 · Q 개인기/감아차기 · E 전력질주'
          : 'WASD 이동 · J 패스/전환 · I 스루패스 · K/Space 슛/태클 · L 크로스/슬라이딩 · U 개인기/감아차기 · Shift 전력질주'}
      </footer>

      {/* Match History Modal */}
      {showHistory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setShowHistory(false)}
        >
          <div
            className="w-full max-w-lg bg-slate-900 border border-white/15 rounded-xl p-6 text-white shadow-2xl animate-fade-up"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-white/10">
              <div>
                <h2 className="text-lg font-bold">최근 경기 전적</h2>
                <div className="text-xs text-slate-400 tabular-nums mt-0.5">
                  {wins}승 · {draws}무 · {losses}패
                </div>
              </div>
              <div className="flex items-center gap-2">
                {history.length > 0 && (
                  <button
                    onClick={onClearHistory}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-rose-300 hover:text-rose-200 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>초기화</span>
                  </button>
                )}
                <button
                  onClick={() => setShowHistory(false)}
                  aria-label="닫기"
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {history.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">
                아직 완료된 경기 기록이 없습니다. 첫 경기를 시작해 보세요!
              </div>
            ) : (
              <div className="mt-3 max-h-80 overflow-y-auto divide-y divide-white/8">
                {history.map((rec) => {
                  const h = getTeamById(rec.homeTeamId);
                  const a = getTeamById(rec.awayTeamId);
                  const label =
                    rec.result === 'WIN' ? '승' : rec.result === 'LOSS' ? '패' : '무';
                  const resColor =
                    rec.result === 'WIN'
                      ? 'text-lime-300'
                      : rec.result === 'LOSS'
                      ? 'text-rose-400'
                      : 'text-slate-300';
                  return (
                    <div
                      key={rec.id}
                      className="flex items-center justify-between py-3 text-sm tabular-nums"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`font-bold w-5 ${resColor}`}>{label}</span>
                        <span className="text-white truncate">{h.name}</span>
                        <span className="font-display font-bold text-base text-white px-1.5">
                          {rec.homeScore} : {rec.awayScore}
                        </span>
                        <span className="text-slate-300 truncate">{a.name}</span>
                        {rec.pkHome !== undefined && (
                          <span className="text-xs text-amber-300">
                            (PK {rec.pkHome}:{rec.pkAway})
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-slate-500 shrink-0 ml-2">
                        {rec.date}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
