import {
  Home,
  Keyboard,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { HudSnapshot, InputState, Side } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  isOnline?: boolean;
  localSide?: Side;
  rttMs?: number | null;
  onlineMenuOpen?: boolean;
  rematchSent?: boolean;
  opponentLeftMsg?: string | null;
  homePlayerName?: string;
  awayPlayerName?: string;
  onTogglePause: () => void;
  onToggleMute: () => void;
  onOpenControls: () => void;
  onStartSecondHalf: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
  onSkipSetPiece: () => void;
  onTouchInput: (patch: Partial<InputState>) => void;
}

function StatBar({
  label,
  homeVal,
  awayVal,
  homeColor,
  awayColor,
  suffix = '',
}: {
  label: string;
  homeVal: number;
  awayVal: number;
  homeColor: string;
  awayColor: string;
  suffix?: string;
}) {
  const total = homeVal + awayVal || 1;
  const hPct = Math.round((homeVal / total) * 100);
  const aPct = 100 - hPct;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs tabular-nums">
        <span className="font-bold text-white w-12 text-left">
          {homeVal}
          {suffix}
        </span>
        <span className="text-slate-400 font-medium">{label}</span>
        <span className="font-bold text-white w-12 text-right">
          {awayVal}
          {suffix}
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-slate-800">
        <div
          className="h-full transition-all duration-300"
          style={{ width: `${hPct}%`, backgroundColor: homeColor }}
        />
        <div
          className="h-full transition-all duration-300"
          style={{ width: `${aPct}%`, backgroundColor: awayColor }}
        />
      </div>
    </div>
  );
}

export function GameHud({
  hud,
  isOnline = false,
  localSide = 'home',
  rttMs = null,
  onlineMenuOpen = false,
  rematchSent = false,
  opponentLeftMsg = null,
  homePlayerName,
  awayPlayerName,
  onTogglePause,
  onToggleMute,
  onOpenControls,
  onStartSecondHalf,
  onRestart,
  onReturnTitle,
  onSkipSetPiece,
  onTouchInput,
}: GameHudProps) {
  const totalPoss = hud.stats.home.possessionTime + hud.stats.away.possessionTime || 1;
  const homePoss = Math.round((hud.stats.home.possessionTime / totalPoss) * 100);
  const awayPoss = 100 - homePoss;

  const homePassPct = hud.stats.home.passesAttempted
    ? Math.round((hud.stats.home.passesCompleted / hud.stats.home.passesAttempted) * 100)
    : 0;
  const awayPassPct = hud.stats.away.passesAttempted
    ? Math.round((hud.stats.away.passesCompleted / hud.stats.away.passesAttempted) * 100)
    : 0;

  const isAddedTime =
    (hud.half === 1 && hud.matchMinute >= 45) || (hud.half === 2 && hud.matchMinute >= 90);
  const clockLabel = `${hud.matchMinute}'`;

  const pk = hud.penalty;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between">
      {/* TOP BAR: TV Scoreboard Bug + Quick Actions */}
      <div className="flex items-start justify-between p-3 sm:p-4 gap-3">
        {/* TV Scoreboard Bug */}
        <div className="pointer-events-auto flex items-stretch bg-slate-950/88 backdrop-blur-md border border-white/15 rounded-lg overflow-hidden shadow-xl">
          {/* Home */}
          <div className="flex items-center">
            <div className="w-1.5 h-full" style={{ backgroundColor: hud.homeTeam.primary }} />
            <span className="px-2.5 sm:px-3 py-1.5 font-display font-extrabold text-sm sm:text-base tracking-wider text-white">
              {hud.homeTeam.shortName}
            </span>
          </div>

          {/* Score */}
          <div className="flex items-center bg-white text-slate-950 px-2.5 sm:px-3 py-1 font-display font-extrabold text-lg sm:text-xl tabular-nums">
            <span>{hud.homeScore}</span>
            <span className="mx-1.5 text-slate-400">-</span>
            <span>{hud.awayScore}</span>
          </div>

          {/* Away */}
          <div className="flex items-center">
            <span className="px-2.5 sm:px-3 py-1.5 font-display font-extrabold text-sm sm:text-base tracking-wider text-white">
              {hud.awayTeam.shortName}
            </span>
            <div className="w-1.5 h-full" style={{ backgroundColor: hud.awayTeam.primary }} />
          </div>

          {/* Match Clock */}
          <div className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-slate-900/90 border-l border-white/10 font-display font-bold text-sm sm:text-base tabular-nums text-lime-300">
            <span>{hud.phase === 'PENALTIES' ? 'PK' : clockLabel}</span>
            {hud.phase !== 'PENALTIES' && (
              <span className="text-[11px] font-sans font-medium text-slate-400">
                {hud.half === 1 ? '전반' : '후반'}
              </span>
            )}
            {isAddedTime && hud.phase !== 'PENALTIES' && (
              <span className="text-[11px] text-amber-300 font-bold">
                +{hud.addedMinutes}
              </span>
            )}
          </div>

          {isOnline && rttMs !== null && (
            <div className="flex items-center px-2 py-1.5 bg-slate-900/75 border-l border-white/10 text-[11px] font-medium tabular-nums text-sky-300">
              {rttMs}ms
            </div>
          )}
        </div>

        {/* Minimal right icon controls */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={onOpenControls}
            aria-label="조작법"
            className="p-2 bg-slate-950/78 hover:bg-slate-800/90 border border-white/12 text-slate-200 hover:text-white rounded-lg transition-colors cursor-pointer"
          >
            <Keyboard className="w-4 h-4" />
          </button>
          <button
            onClick={onToggleMute}
            aria-label={hud.muted ? '소리 켜기' : '음소거'}
            className="p-2 bg-slate-950/78 hover:bg-slate-800/90 border border-white/12 text-slate-200 hover:text-white rounded-lg transition-colors cursor-pointer"
          >
            {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            onClick={onTogglePause}
            aria-label="일시정지"
            className="p-2 bg-slate-950/78 hover:bg-slate-800/90 border border-white/12 text-slate-200 hover:text-white rounded-lg transition-colors cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Penalty Shootout Top-Center Tracker */}
      {hud.phase === 'PENALTIES' && pk && (
        <div className="absolute top-16 sm:top-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 pointer-events-none">
          <div className="flex items-center gap-5 px-4 py-2 bg-slate-950/88 border border-white/15 rounded-xl backdrop-blur-md shadow-xl">
            {/* Home PK circles */}
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold text-white mr-1">{hud.homeTeam.shortName}</span>
              {[0, 1, 2, 3, 4].map((i) => {
                const res = pk.homeResults[i];
                return (
                  <span
                    key={i}
                    className={`w-3.5 h-3.5 rounded-full border ${
                      res === 'GOAL'
                        ? 'bg-lime-400 border-lime-300'
                        : res === 'MISS'
                        ? 'bg-rose-500 border-rose-400'
                        : 'bg-slate-800 border-white/25'
                    }`}
                  />
                );
              })}
            </div>
            <span className="text-xs font-display font-bold text-amber-300">승부차기</span>
            {/* Away PK circles */}
            <div className="flex items-center gap-1.5">
              {[0, 1, 2, 3, 4].map((i) => {
                const res = pk.awayResults[i];
                return (
                  <span
                    key={i}
                    className={`w-3.5 h-3.5 rounded-full border ${
                      res === 'GOAL'
                        ? 'bg-lime-400 border-lime-300'
                        : res === 'MISS'
                        ? 'bg-rose-500 border-rose-400'
                        : 'bg-slate-800 border-white/25'
                    }`}
                  />
                );
              })}
              <span className="text-xs font-bold text-white ml-1">{hud.awayTeam.shortName}</span>
            </div>
          </div>

          {pk.subPhase === 'AIM' && (
            <div className="px-3.5 py-1 bg-slate-950/80 border border-lime-400/35 rounded-lg text-xs font-semibold text-lime-300">
              {(isOnline ? pk.turnSide === localSide : pk.turnSide === 'home' || hud.mode === '2P')
                ? '타이밍에 맞춰 슛 키(D / S / Space)로 슛!'
                : '↑ / ↓ 키로 골키퍼 다이빙 방향 선택!'}
            </div>
          )}
        </div>
      )}

      {/* Subtle top-center Notice / Set Piece toast */}
      {hud.noticeText && hud.phase !== 'GOAL' && (
        <div className="pointer-events-auto absolute top-16 left-1/2 -translate-x-1/2 flex items-center gap-3 px-4 py-1.5 bg-slate-950/82 border border-white/15 rounded-lg text-sm font-bold text-white shadow-lg animate-fade-up">
          <span>{hud.noticeText}</span>
          {hud.canSkipSetPiece && (
            <button
              onClick={onSkipSetPiece}
              className="px-2 py-0.5 bg-lime-400 text-slate-950 text-xs font-bold rounded cursor-pointer"
            >
              바로 차기
            </button>
          )}
        </div>
      )}

      {/* GOAL! Dramatic Broadcast Celebration Banner */}
      {hud.phase === 'GOAL' && hud.goalBanner && (
        <div className="fixed top-1/2 left-1/2 z-30 animate-goal-pop pointer-events-none flex flex-col items-center text-center">
          <div
            className="px-10 py-3 rounded-xl shadow-2xl border border-white/30"
            style={{
              backgroundColor:
                hud.goalBanner.side === 'home'
                  ? hud.homeTeam.primary
                  : hud.awayTeam.primary,
            }}
          >
            <div className="font-display font-extrabold italic text-6xl sm:text-7xl tracking-wider text-white drop-shadow-md leading-none">
              GOAL!
            </div>
          </div>
          <div className="mt-2.5 px-5 py-1.5 bg-slate-950/90 border border-white/20 rounded-lg text-sm sm:text-base font-bold text-white tabular-nums">
            {hud.goalBanner.scorerNumber > 0 && (
              <span className="text-lime-300 mr-1.5">#{hud.goalBanner.scorerNumber}</span>
            )}
            <span>{hud.goalBanner.scorerName}</span>
            <span className="mx-2 text-slate-400">·</span>
            <span className="text-amber-300">{hud.goalBanner.minute}&apos;</span>
          </div>
        </div>
      )}

      {/* BOTTOM BAR: Active player nameplates + Mobile Touch Controls */}
      <div className="flex items-end justify-between p-3 sm:p-4">
        {/* Active Home Player Nameplate */}
        {hud.activeHomePlayer &&
        (hud.phase === 'PLAYING' || hud.phase === 'KICKOFF' || hud.phase === 'SET_PIECE') ? (
          <div className="bg-slate-950/82 backdrop-blur-md border border-white/12 rounded-lg px-3 py-2 min-w-[144px] shadow-lg">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 truncate">
                <span
                  className={`font-display font-extrabold text-sm tabular-nums ${
                    isOnline && localSide === 'away' ? 'text-sky-300' : 'text-lime-300'
                  }`}
                >
                  {hud.activeHomePlayer.number}
                </span>
                <span className="font-bold text-white truncate">
                  {hud.activeHomePlayer.name}
                </span>
              </div>
              <span className="text-[10px] font-display font-bold text-slate-400">
                {isOnline ? (localSide === 'home' ? '나' : homePlayerName ?? '상대') : hud.activeHomePlayer.role}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full transition-all duration-100"
                style={{
                  width: `${hud.activeHomePlayer.stamina}%`,
                  backgroundColor:
                    hud.activeHomePlayer.stamina < 25
                      ? '#ef4444'
                      : hud.activeHomePlayer.stamina < 55
                      ? '#facc15'
                      : isOnline && localSide === 'away'
                      ? '#38bdf8'
                      : '#a3e635',
                }}
              />
            </div>
          </div>
        ) : (
          <div />
        )}

        {/* Active Away Player Nameplate (2P / Online) */}
        {hud.mode === '2P' &&
        hud.activeAwayPlayer &&
        (hud.phase === 'PLAYING' || hud.phase === 'KICKOFF' || hud.phase === 'SET_PIECE') ? (
          <div className="bg-slate-950/82 backdrop-blur-md border border-white/12 rounded-lg px-3 py-2 min-w-[144px] shadow-lg">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 truncate">
                <span
                  className={`font-display font-extrabold text-sm tabular-nums ${
                    isOnline && localSide === 'away' ? 'text-lime-300' : 'text-sky-300'
                  }`}
                >
                  {hud.activeAwayPlayer.number}
                </span>
                <span className="font-bold text-white truncate">
                  {hud.activeAwayPlayer.name}
                </span>
              </div>
              <span className="text-[10px] font-display font-bold text-slate-400">
                {isOnline ? (localSide === 'away' ? '나' : awayPlayerName ?? '상대') : hud.activeAwayPlayer.role}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full transition-all duration-100"
                style={{
                  width: `${hud.activeAwayPlayer.stamina}%`,
                  backgroundColor:
                    hud.activeAwayPlayer.stamina < 25
                      ? '#ef4444'
                      : hud.activeAwayPlayer.stamina < 55
                      ? '#facc15'
                      : isOnline && localSide === 'away'
                      ? '#a3e635'
                      : '#38bdf8',
                }}
              />
            </div>
          </div>
        ) : (
          <div />
        )}
      </div>

      {/* Responsive Touch Gamepad (visible on touch / narrow viewports only) */}
      {(hud.phase === 'PLAYING' || hud.phase === 'SET_PIECE' || hud.phase === 'PENALTIES') && (
        <div className="pointer-events-none md:hidden fixed inset-x-0 bottom-14 flex items-end justify-between px-3">
          {/* Simple D-Pad */}
          <div className="pointer-events-auto grid grid-cols-3 gap-1.5 w-32 h-32">
            <div />
            <button
              onPointerDown={() => onTouchInput({ up: true })}
              onPointerUp={() => onTouchInput({ up: false })}
              onPointerLeave={() => onTouchInput({ up: false })}
              className="bg-slate-900/65 border border-white/20 rounded-lg text-white font-bold active:bg-white/30"
            >
              ↑
            </button>
            <div />
            <button
              onPointerDown={() => onTouchInput({ left: true })}
              onPointerUp={() => onTouchInput({ left: false })}
              onPointerLeave={() => onTouchInput({ left: false })}
              className="bg-slate-900/65 border border-white/20 rounded-lg text-white font-bold active:bg-white/30"
            >
              ←
            </button>
            <div />
            <button
              onPointerDown={() => onTouchInput({ right: true })}
              onPointerUp={() => onTouchInput({ right: false })}
              onPointerLeave={() => onTouchInput({ right: false })}
              className="bg-slate-900/65 border border-white/20 rounded-lg text-white font-bold active:bg-white/30"
            >
              →
            </button>
            <div />
            <button
              onPointerDown={() => onTouchInput({ down: true })}
              onPointerUp={() => onTouchInput({ down: false })}
              onPointerLeave={() => onTouchInput({ down: false })}
              className="bg-slate-900/65 border border-white/20 rounded-lg text-white font-bold active:bg-white/30"
            >
              ↓
            </button>
            <div />
          </div>

          {/* Action Buttons */}
          <div className="pointer-events-auto grid grid-cols-2 gap-2">
            <button
              onPointerDown={() => onTouchInput({ through: true })}
              onPointerUp={() => onTouchInput({ through: false })}
              className="w-14 h-14 rounded-full bg-amber-500/80 border border-white/25 text-xs font-bold text-slate-950 active:scale-95"
            >
              스루
            </button>
            <button
              onPointerDown={() => onTouchInput({ loft: true })}
              onPointerUp={() => onTouchInput({ loft: false })}
              className="w-14 h-14 rounded-full bg-sky-500/80 border border-white/25 text-xs font-bold text-white active:scale-95"
            >
              로빙
            </button>
            <button
              onPointerDown={() => onTouchInput({ pass: true })}
              onPointerUp={() => onTouchInput({ pass: false })}
              className="w-14 h-14 rounded-full bg-emerald-500/85 border border-white/25 text-xs font-bold text-slate-950 active:scale-95"
            >
              패스
            </button>
            <button
              onPointerDown={() => onTouchInput({ shoot: true })}
              onPointerUp={() => onTouchInput({ shoot: false })}
              className="w-14 h-14 rounded-full bg-rose-500/85 border border-white/25 text-xs font-bold text-white active:scale-95"
            >
              슛
            </button>
          </div>
        </div>
      )}

      {/* PAUSE / ONLINE MENU OVERLAY */}
      {(hud.phase === 'PAUSED' || (isOnline && onlineMenuOpen)) && !opponentLeftMsg && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/68 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-white/15 rounded-2xl p-6 text-center text-white shadow-2xl animate-fade-up">
            <h2 className="font-display font-extrabold text-3xl tracking-wide mb-1">
              {isOnline ? '경기 메뉴' : '일시정지'}
            </h2>
            <p className="text-xs text-slate-400 mb-6 tabular-nums">
              {hud.homeTeam.shortName} {hud.homeScore} - {hud.awayScore} {hud.awayTeam.shortName} ·{' '}
              {hud.half === 1 ? '전반' : '후반'} {hud.matchMinute}&apos;
            </p>
            {isOnline && (
              <p className="text-[11px] text-amber-300/90 mb-4 -mt-3">
                온라인 경기는 메뉴를 열어도 실시간으로 계속 진행됩니다.
              </p>
            )}
            <div className="flex flex-col gap-2.5">
              <button
                onClick={onTogglePause}
                className="w-full flex items-center justify-center gap-2 py-3 bg-lime-400 hover:bg-lime-300 text-slate-950 font-bold text-sm rounded-xl transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-slate-950" />
                <span>경기 계속하기</span>
              </button>
              <button
                onClick={onOpenControls}
                className="w-full flex items-center justify-center gap-2 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-medium text-sm rounded-xl transition-colors cursor-pointer"
              >
                <Keyboard className="w-4 h-4" />
                <span>조작법 보기</span>
              </button>
              {!isOnline && (
                <button
                  onClick={onRestart}
                  className="w-full flex items-center justify-center gap-2 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-medium text-sm rounded-xl transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>다시 시작</span>
                </button>
              )}
              <button
                onClick={onReturnTitle}
                className="w-full flex items-center justify-center gap-2 py-2.5 text-slate-300 hover:text-white hover:bg-white/5 font-medium text-sm rounded-xl transition-colors cursor-pointer"
              >
                <Home className="w-4 h-4" />
                <span>{isOnline ? '경기 나가기' : '로비로 돌아가기'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OPPONENT DISCONNECTED OVERLAY */}
      {opponentLeftMsg && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-white/15 rounded-2xl p-6 text-center text-white shadow-2xl animate-fade-up">
            <h2 className="font-display font-extrabold text-2xl tracking-wide mb-2">
              경기 종료
            </h2>
            <p className="text-sm text-slate-300 mb-6">{opponentLeftMsg}</p>
            <button
              onClick={onReturnTitle}
              className="w-full flex items-center justify-center gap-2 py-3 bg-lime-400 hover:bg-lime-300 text-slate-950 font-bold text-sm rounded-xl transition-colors cursor-pointer"
            >
              <Home className="w-4 h-4" />
              <span>로비로 돌아가기</span>
            </button>
          </div>
        </div>
      )}

      {/* HALFTIME STATS OVERLAY */}
      {hud.phase === 'HALFTIME' && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/72 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-slate-900 border border-white/15 rounded-2xl p-6 text-white shadow-2xl animate-fade-up">
            <div className="text-center pb-4 border-b border-white/10">
              <div className="text-xs font-medium text-amber-300 mb-1">전반전 종료</div>
              <div className="flex items-center justify-center gap-5">
                <span className="font-bold text-base truncate max-w-[110px]">
                  {hud.homeTeam.name}
                </span>
                <span className="font-display font-extrabold text-4xl tabular-nums">
                  {hud.homeScore} : {hud.awayScore}
                </span>
                <span className="font-bold text-base truncate max-w-[110px]">
                  {hud.awayTeam.name}
                </span>
              </div>
            </div>

            <div className="py-5 space-y-3.5">
              <StatBar
                label="점유율"
                homeVal={homePoss}
                awayVal={awayPoss}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
                suffix="%"
              />
              <StatBar
                label="슈팅"
                homeVal={hud.stats.home.shots}
                awayVal={hud.stats.away.shots}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
              />
              <StatBar
                label="유효 슈팅"
                homeVal={hud.stats.home.shotsOnTarget}
                awayVal={hud.stats.away.shotsOnTarget}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
              />
              <StatBar
                label="패스 성공률"
                homeVal={homePassPct}
                awayVal={awayPassPct}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
                suffix="%"
              />
              <StatBar
                label="태클"
                homeVal={hud.stats.home.tackles}
                awayVal={hud.stats.away.tackles}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
              />
            </div>

            <button
              onClick={onStartSecondHalf}
              className="w-full flex items-center justify-center gap-2 py-3.5 bg-lime-400 hover:bg-lime-300 text-slate-950 font-display font-extrabold text-lg tracking-wide rounded-xl transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-slate-950" />
              <span>후반전 시작 (진영 교체)</span>
            </button>
          </div>
        </div>
      )}

      {/* FULL-TIME / GAME OVER OVERLAY */}
      {hud.phase === 'GAME_OVER' && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/78 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-white/15 rounded-2xl p-6 text-white shadow-2xl animate-fade-up max-h-[90vh] overflow-y-auto">
            <div className="text-center pb-5 border-b border-white/10">
              <div className="text-xs font-semibold text-lime-300 mb-1">
                {hud.winner === 'home'
                  ? `${hud.homeTeam.name} 승리!`
                  : hud.winner === 'away'
                  ? `${hud.awayTeam.name} 승리!`
                  : '무승부'}
              </div>
              <div className="flex items-center justify-center gap-4">
                <div className="text-right flex-1 min-w-0">
                  <div className="font-bold text-lg truncate">{hud.homeTeam.name}</div>
                </div>
                <div className="font-display font-extrabold text-5xl tabular-nums shrink-0 px-2">
                  {hud.homeScore} : {hud.awayScore}
                </div>
                <div className="text-left flex-1 min-w-0">
                  <div className="font-bold text-lg truncate">{hud.awayTeam.name}</div>
                </div>
              </div>
              {hud.penalty && (
                <div className="mt-1.5 text-sm font-bold text-amber-300 tabular-nums">
                  승부차기 {hud.penalty.homeResults.filter((r) => r === 'GOAL').length} :{' '}
                  {hud.penalty.awayResults.filter((r) => r === 'GOAL').length}
                </div>
              )}
            </div>

            {hud.goalLog.length > 0 && (
              <div className="py-3 border-b border-white/10 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-slate-300 tabular-nums">
                {hud.goalLog.map((g, idx) => (
                  <span key={idx}>
                    {g.minute}&apos; {g.scorerName} ({g.side === 'home' ? hud.homeTeam.shortName : hud.awayTeam.shortName})
                  </span>
                ))}
              </div>
            )}

            <div className="py-5 space-y-3">
              <StatBar
                label="점유율"
                homeVal={homePoss}
                awayVal={awayPoss}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
                suffix="%"
              />
              <StatBar
                label="슈팅"
                homeVal={hud.stats.home.shots}
                awayVal={hud.stats.away.shots}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
              />
              <StatBar
                label="유효 슈팅"
                homeVal={hud.stats.home.shotsOnTarget}
                awayVal={hud.stats.away.shotsOnTarget}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
              />
              <StatBar
                label="패스 성공률"
                homeVal={homePassPct}
                awayVal={awayPassPct}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
                suffix="%"
              />
              <StatBar
                label="코너킥"
                homeVal={hud.stats.home.corners}
                awayVal={hud.stats.away.corners}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
              />
              <StatBar
                label="골키퍼 선방"
                homeVal={hud.stats.home.saves}
                awayVal={hud.stats.away.saves}
                homeColor={hud.homeTeam.primary}
                awayColor={hud.awayTeam.primary}
              />
            </div>

            <div className="flex items-center gap-3">
              <button
                disabled={isOnline && rematchSent}
                onClick={onRestart}
                className="flex-1 flex items-center justify-center gap-2 py-3 bg-lime-400 hover:bg-lime-300 disabled:opacity-55 text-slate-950 font-bold text-sm rounded-xl transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{isOnline && rematchSent ? '상대 수락 대기 중...' : '재경기'}</span>
              </button>
              <button
                onClick={onReturnTitle}
                className="flex-1 flex items-center justify-center gap-2 py-3 bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm rounded-xl transition-colors cursor-pointer"
              >
                <Home className="w-4 h-4" />
                <span>로비로</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
