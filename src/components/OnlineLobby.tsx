import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Globe,
  Loader2,
  LogOut,
  Play,
  Plus,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { RoomSettings, RoomStatePayload } from '../game/netTypes';
import { TEAMS, getTeamById } from '../game/teams';
import type { FormationId, StadiumTime } from '../game/types';
import { TeamJersey } from './TeamJersey';

interface OnlineLobbyProps {
  open: boolean;
  connected: boolean;
  rttMs: number | null;
  playerName: string;
  selectedTeamId: string;
  initialRoomCode: string;
  room: RoomStatePayload | null;
  queueWaiting: boolean;
  queueCount: number;
  errorMsg: string | null;
  infoMsg: string | null;
  onChangeName: (name: string) => void;
  onChangeLocalTeam: (teamId: string) => void;
  onQuickMatch: () => void;
  onCancelQueue: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onUpdateRoomTeam: (teamId: string) => void;
  onUpdateSettings: (patch: Partial<RoomSettings>) => void;
  onToggleReady: (ready: boolean) => void;
  onStartMatch: () => void;
  onClose: () => void;
}

export function OnlineLobby({
  open,
  connected,
  rttMs,
  playerName,
  selectedTeamId,
  initialRoomCode,
  room,
  queueWaiting,
  queueCount,
  errorMsg,
  infoMsg,
  onChangeName,
  onChangeLocalTeam,
  onQuickMatch,
  onCancelQueue,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onUpdateRoomTeam,
  onUpdateSettings,
  onToggleReady,
  onStartMatch,
  onClose,
}: OnlineLobbyProps) {
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const isHost = room?.youSide === 'home';
  const mySlot = room ? (room.youSide === 'home' ? room.players.home : room.players.away) : null;
  const otherSlot = room ? (room.youSide === 'home' ? room.players.away : room.players.home) : null;
  const canHostStart = Boolean(room?.players.home && room?.players.away && room.players.away.ready);

  const cycleTeam = (currentId: string, avoidId: string | undefined, dir: 1 | -1, onSelect: (id: string) => void) => {
    let idx = TEAMS.findIndex((t) => t.id === currentId);
    for (let step = 0; step < TEAMS.length; step++) {
      idx = (idx + dir + TEAMS.length) % TEAMS.length;
      if (TEAMS[idx].id !== avoidId) {
        onSelect(TEAMS[idx].id);
        return;
      }
    }
  };

  const handleCopyInvite = async () => {
    if (!room) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback: copy room code via prompt-free textarea
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const localTeam = getTeamById(selectedTeamId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/82 backdrop-blur-md p-4 overflow-y-auto"
      onClick={() => {
        if (!room && !queueWaiting) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl bg-slate-900/95 border border-white/15 rounded-2xl p-5 sm:p-7 text-white shadow-2xl animate-fade-up my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5 text-lime-400" />
            <div>
              <h2 className="font-display font-extrabold text-2xl tracking-wide leading-none">
                온라인 1대1
              </h2>
              <div className="mt-1 text-xs text-slate-400 flex items-center gap-2 tabular-nums">
                <span>{connected ? '서버 연결됨' : '연결 중...'}</span>
                {connected && rttMs !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-lime-300">{rttMs}ms</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              if (room) onLeaveRoom();
              else if (queueWaiting) onCancelQueue();
              onClose();
            }}
            aria-label="닫기"
            className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Feedback banner */}
        {errorMsg && (
          <div className="mt-4 px-3.5 py-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs font-medium text-rose-200">
            {errorMsg}
          </div>
        )}
        {infoMsg && !errorMsg && (
          <div className="mt-4 px-3.5 py-2.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-xs font-medium text-amber-200">
            {infoMsg}
          </div>
        )}

        {/* VIEW 1: ENTRY (Create / Join / Quick Match) */}
        {!room && (
          <div className="pt-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center pb-5 border-b border-white/10">
              <div className="sm:col-span-7 space-y-2">
                <label className="block text-xs text-slate-400 font-medium">
                  닉네임
                </label>
                <input
                  type="text"
                  maxLength={14}
                  value={playerName}
                  onChange={(e) => onChangeName(e.target.value)}
                  placeholder="닉네임 입력"
                  className="w-full px-3.5 py-2.5 bg-slate-950 border border-white/15 rounded-xl text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-lime-400"
                />
                <p className="text-[11px] text-slate-400">
                  다른 컴퓨터에서 같은 초대 링크 또는 방 코드로 접속하면 바로 대결할 수 있습니다.
                </p>
              </div>

              <div className="sm:col-span-5 flex items-center justify-between gap-1 bg-slate-950/60 border border-white/10 rounded-xl p-3">
                <button
                  onClick={() => cycleTeam(selectedTeamId, undefined, -1, onChangeLocalTeam)}
                  aria-label="이전 팀"
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <div className="flex flex-col items-center text-center min-w-0">
                  <TeamJersey team={localTeam} size={50} />
                  <span className="mt-1 text-xs font-bold text-white truncate max-w-[110px]">
                    {localTeam.name}
                  </span>
                </div>
                <button
                  onClick={() => cycleTeam(selectedTeamId, undefined, 1, onChangeLocalTeam)}
                  aria-label="다음 팀"
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>
            </div>

            {queueWaiting ? (
              <div className="py-8 flex flex-col items-center text-center gap-4">
                <Loader2 className="w-9 h-9 text-lime-400 animate-spin" />
                <div>
                  <div className="text-base font-bold text-white">상대방을 찾는 중...</div>
                  <div className="mt-1 text-xs text-slate-400 tabular-nums">
                    현재 대기 인원 {queueCount}명
                  </div>
                </div>
                <button
                  onClick={onCancelQueue}
                  className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                >
                  매칭 취소
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    disabled={!connected}
                    onClick={onQuickMatch}
                    className="flex items-center justify-center gap-2 py-3.5 px-5 bg-lime-400 hover:bg-lime-300 disabled:opacity-45 text-slate-950 font-bold text-sm rounded-xl transition-colors cursor-pointer"
                  >
                    <Users className="w-4 h-4" />
                    <span>빠른 매칭</span>
                  </button>
                  <button
                    disabled={!connected}
                    onClick={onCreateRoom}
                    className="flex items-center justify-center gap-2 py-3.5 px-5 bg-slate-800 hover:bg-slate-700 disabled:opacity-45 border border-white/12 text-white font-bold text-sm rounded-xl transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4 text-lime-300" />
                    <span>방 만들기</span>
                  </button>
                </div>

                {/* Join by code */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (joinCode.trim().length >= 3) onJoinRoom(joinCode.trim().toUpperCase());
                  }}
                  className="flex items-center gap-2 pt-2"
                >
                  <input
                    type="text"
                    maxLength={8}
                    value={joinCode}
                    onChange={(e) =>
                      setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                    placeholder="방 코드 입력 (예: A7K2M)"
                    className="flex-1 px-3.5 py-2.5 bg-slate-950 border border-white/15 rounded-xl text-sm font-display font-bold tracking-widest uppercase text-white placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="submit"
                    disabled={!connected || joinCode.trim().length < 3}
                    className="px-5 py-2.5 bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-sm rounded-xl whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    입장
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* VIEW 2: ROOM LOBBY */}
        {room && (
          <div className="pt-5 space-y-5">
            {/* Room Code + Invite Copy */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-slate-950/75 border border-white/12 rounded-xl">
              <div>
                <div className="text-[11px] text-slate-400">방 코드</div>
                <div className="font-display font-extrabold text-3xl tracking-[0.22em] text-lime-300 leading-tight tabular-nums">
                  {room.roomCode}
                </div>
              </div>
              <button
                onClick={handleCopyInvite}
                className="flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-white/12 text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-lime-400" />
                    <span>복사됨</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>초대 링크 복사</span>
                  </>
                )}
              </button>
            </div>

            {/* Home vs Away player cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(['home', 'away'] as const).map((side) => {
                const slot = room.players[side];
                const isMine = room.youSide === side;
                const team = slot ? getTeamById(slot.teamId) : null;
                const accent = side === 'home' ? 'text-lime-300' : 'text-sky-300';
                const border = isMine
                  ? side === 'home'
                    ? 'border-lime-400/50'
                    : 'border-sky-400/50'
                  : 'border-white/10';

                return (
                  <div
                    key={side}
                    className={`rounded-xl bg-slate-950/65 border ${border} p-4 flex flex-col items-center text-center min-h-[196px] justify-between`}
                  >
                    <div className="w-full flex items-center justify-between text-xs">
                      <span className={`font-bold ${accent}`}>
                        {side === 'home' ? '홈 · 방장' : '원정 · 게스트'}
                      </span>
                      {slot && (
                        <span
                          className={`font-semibold ${
                            slot.ready ? 'text-lime-300' : 'text-slate-400'
                          }`}
                        >
                          {side === 'home' ? (isMine ? '나' : '방장') : slot.ready ? '준비 완료' : '대기 중'}
                        </span>
                      )}
                    </div>

                    {slot && team ? (
                      <>
                        <div className="w-full flex items-center justify-center gap-2 my-2">
                          {isMine && (
                            <button
                              onClick={() =>
                                cycleTeam(slot.teamId, otherSlot?.teamId, -1, onUpdateRoomTeam)
                              }
                              aria-label="이전 팀"
                              className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
                            >
                              <ChevronLeft className="w-5 h-5" />
                            </button>
                          )}
                          <TeamJersey team={team} size={64} />
                          {isMine && (
                            <button
                              onClick={() =>
                                cycleTeam(slot.teamId, otherSlot?.teamId, 1, onUpdateRoomTeam)
                              }
                              aria-label="다음 팀"
                              className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
                            >
                              <ChevronRight className="w-5 h-5" />
                            </button>
                          )}
                        </div>
                        <div>
                          <div className="font-bold text-sm text-white truncate max-w-[180px]">
                            {slot.name} {isMine ? '(나)' : ''}
                          </div>
                          <div className="text-xs text-slate-400 mt-0.5 tabular-nums">
                            {team.name} · OVR {team.ovr}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500">
                        <Loader2 className="w-6 h-6 animate-spin text-slate-500" />
                        <span className="text-xs">상대방 입장 대기 중</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Host Match Settings */}
            <div
              className={`grid grid-cols-3 gap-3 text-xs pt-2 border-t border-white/10 ${
                !isHost ? 'opacity-65 pointer-events-none' : ''
              }`}
            >
              <div>
                <div className="text-slate-400 mb-1.5">경기 시간</div>
                <div className="flex p-0.5 bg-slate-950 rounded-lg">
                  {[120, 180, 300].map((sec) => (
                    <button
                      key={sec}
                      onClick={() => onUpdateSettings({ durationSeconds: sec })}
                      className={`flex-1 py-1.5 rounded-md font-medium tabular-nums cursor-pointer ${
                        room.settings.durationSeconds === sec
                          ? 'bg-white text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {sec / 60}분
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-slate-400 mb-1.5">포메이션</div>
                <select
                  value={room.settings.formation}
                  onChange={(e) =>
                    onUpdateSettings({ formation: e.target.value as FormationId })
                  }
                  aria-label="포메이션"
                  className="w-full py-1.5 px-2.5 bg-slate-950 border border-white/10 rounded-lg text-white font-medium cursor-pointer"
                >
                  {(['2-3-1', '3-2-1', '2-2-2'] as FormationId[]).map((f) => (
                    <option key={f} value={f} className="bg-slate-900">
                      {f}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="text-slate-400 mb-1.5">경기장 조명</div>
                <div className="flex p-0.5 bg-slate-950 rounded-lg">
                  {(['NIGHT', 'DAY'] as StadiumTime[]).map((t) => (
                    <button
                      key={t}
                      onClick={() => onUpdateSettings({ stadiumTime: t })}
                      className={`flex-1 py-1.5 rounded-md font-medium cursor-pointer ${
                        room.settings.stadiumTime === t
                          ? 'bg-white text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {t === 'NIGHT' ? '야간' : '주간'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Bottom Actions */}
            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={onLeaveRoom}
                className="flex items-center justify-center gap-1.5 px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold rounded-xl transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>나가기</span>
              </button>

              {isHost ? (
                <button
                  disabled={!canHostStart}
                  onClick={onStartMatch}
                  className="flex-1 flex items-center justify-center gap-2 py-3 bg-lime-400 hover:bg-lime-300 disabled:opacity-45 text-slate-950 font-display font-extrabold text-xl tracking-wide rounded-xl transition-colors cursor-pointer"
                >
                  <Play className="w-5 h-5 fill-slate-950" />
                  <span>
                    {!room.players.away
                      ? '상대 대기 중'
                      : !room.players.away.ready
                      ? '상대 준비 대기'
                      : '킥오프'}
                  </span>
                </button>
              ) : (
                <button
                  onClick={() => onToggleReady(!mySlot?.ready)}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 font-bold text-sm rounded-xl transition-colors cursor-pointer ${
                    mySlot?.ready
                      ? 'bg-slate-700 hover:bg-slate-600 text-white'
                      : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>{mySlot?.ready ? '준비 취소' : '준비 완료'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
