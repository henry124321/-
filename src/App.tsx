/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ControlsModal } from './components/ControlsModal';
import { GameHud } from './components/GameHud';
import { OnlineLobby } from './components/OnlineLobby';
import { TitleScreen } from './components/TitleScreen';
import { soccerAudio } from './game/audio';
import { SoccerEngine } from './game/engine';
import { getRoomCodeFromUrl, netClient } from './game/netClient';
import type { RoomSettings, RoomStatePayload } from './game/netTypes';
import { SoccerRenderer } from './game/renderer';
import {
  appendMatchRecord,
  clearMatchHistory,
  loadMatchHistory,
  loadPreferences,
  savePreferences,
} from './game/storage';
import type {
  ControlPreset,
  HudSnapshot,
  InputState,
  MatchConfig,
  MatchRecord,
  Side,
} from './game/types';

const NICKNAME_KEY = 'pitch_master_nickname_v1';

function loadNickname(): string {
  try {
    const saved = localStorage.getItem(NICKNAME_KEY);
    if (saved && saved.trim()) return saved.trim().slice(0, 14);
  } catch {
    // ignore storage errors
  }
  return `플레이어${Math.floor(100 + Math.random() * 899)}`;
}

function createInitialConfig(): MatchConfig {
  const prefs = loadPreferences();
  soccerAudio.setMuted(prefs.muted);
  return {
    mode: '1P',
    homeTeamId: prefs.homeTeamId,
    awayTeamId: prefs.awayTeamId,
    difficulty: prefs.difficulty,
    durationSeconds: prefs.durationSeconds,
    formation: prefs.formation,
    stadiumTime: prefs.stadiumTime,
    controlPreset: prefs.controlPreset,
  };
}

function readSinglePlayerInput(
  keys: Set<string>,
  touch: Partial<InputState>,
  preset: ControlPreset
): InputState {
  if (preset === 'FIFA') {
    return {
      up: keys.has('ArrowUp') || Boolean(touch.up),
      down: keys.has('ArrowDown') || Boolean(touch.down),
      left: keys.has('ArrowLeft') || Boolean(touch.left),
      right: keys.has('ArrowRight') || Boolean(touch.right),
      sprint:
        keys.has('KeyE') ||
        keys.has('ShiftLeft') ||
        keys.has('ShiftRight') ||
        Boolean(touch.sprint),
      pass: keys.has('KeyS') || Boolean(touch.pass),
      through: keys.has('KeyW') || Boolean(touch.through),
      shoot: keys.has('KeyD') || keys.has('Space') || Boolean(touch.shoot),
      loft: keys.has('KeyA') || Boolean(touch.loft),
      skill:
        keys.has('KeyQ') ||
        keys.has('KeyZ') ||
        keys.has('KeyC') ||
        Boolean(touch.skill),
    };
  }
  return {
    up: keys.has('KeyW') || keys.has('ArrowUp') || Boolean(touch.up),
    down: keys.has('KeyS') || keys.has('ArrowDown') || Boolean(touch.down),
    left: keys.has('KeyA') || keys.has('ArrowLeft') || Boolean(touch.left),
    right: keys.has('KeyD') || keys.has('ArrowRight') || Boolean(touch.right),
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight') || Boolean(touch.sprint),
    pass: keys.has('KeyJ') || Boolean(touch.pass),
    through: keys.has('KeyI') || Boolean(touch.through),
    shoot: keys.has('KeyK') || keys.has('Space') || Boolean(touch.shoot),
    loft: keys.has('KeyL') || Boolean(touch.loft),
    skill: keys.has('KeyU') || Boolean(touch.skill),
  };
}

function inputsEqual(a: InputState, b: InputState): boolean {
  return (
    a.up === b.up &&
    a.down === b.down &&
    a.left === b.left &&
    a.right === b.right &&
    a.sprint === b.sprint &&
    a.pass === b.pass &&
    a.shoot === b.shoot &&
    a.loft === b.loft &&
    a.through === b.through &&
    a.skill === b.skill
  );
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<SoccerEngine | null>(null);
  const rendererRef = useRef<SoccerRenderer | null>(null);
  const configRef = useRef<MatchConfig>(createInitialConfig());
  const keysRef = useRef<Set<string>>(new Set());
  const touchInputRef = useRef<Partial<InputState>>({});
  const onlineActiveRef = useRef(false);
  const onlineSideRef = useRef<Side>('home');
  const lastSentInputRef = useRef<InputState | null>(null);
  const lastInputSendTsRef = useRef(0);
  const lastHudKeyRef = useRef('');
  const recordedOnlineFinishRef = useRef(false);
  const initialInviteCode = useRef<string>(getRoomCodeFromUrl() ?? '');

  const [config, setConfig] = useState<MatchConfig>(() => configRef.current);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [history, setHistory] = useState<MatchRecord[]>(() => loadMatchHistory());
  const [showControls, setShowControls] = useState(false);

  // Online 1v1 state
  const [showOnlineLobby, setShowOnlineLobby] = useState<boolean>(
    () => Boolean(initialInviteCode.current)
  );
  const [wsConnected, setWsConnected] = useState(false);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [playerName, setPlayerName] = useState<string>(() => loadNickname());
  const [onlineTeamId, setOnlineTeamId] = useState<string>(() => configRef.current.homeTeamId);
  const [room, setRoom] = useState<RoomStatePayload | null>(null);
  const [queueWaiting, setQueueWaiting] = useState(false);
  const [queueCount, setQueueCount] = useState(0);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineInfo, setOnlineInfo] = useState<string | null>(null);
  const [onlineActive, setOnlineActive] = useState(false);
  const [onlineSide, setOnlineSide] = useState<Side>('home');
  const [onlineMenuOpen, setOnlineMenuOpen] = useState(false);
  const [rematchSent, setRematchSent] = useState(false);
  const [opponentLeftMsg, setOpponentLeftMsg] = useState<string | null>(null);

  const persistPrefs = useCallback((cfg: MatchConfig, muted: boolean) => {
    savePreferences({
      homeTeamId: cfg.homeTeamId,
      awayTeamId: cfg.awayTeamId,
      difficulty: cfg.difficulty,
      durationSeconds: cfg.durationSeconds,
      formation: cfg.formation,
      stadiumTime: cfg.stadiumTime,
      controlPreset: cfg.controlPreset,
      muted,
    });
  }, []);

  const syncInputs = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const keys = keysRef.current;
    const touch = touchInputRef.current;
    const cfg = configRef.current;

    if (onlineActiveRef.current) {
      // Both players on separate computers use their own 1P controls!
      const localInp = readSinglePlayerInput(keys, touch, cfg.controlPreset);
      engine.updateRemotePassTarget(localInp);
      const now = performance.now();
      const prev = lastSentInputRef.current;
      const changed = !prev || !inputsEqual(prev, localInp);
      const anyHeld =
        localInp.up ||
        localInp.down ||
        localInp.left ||
        localInp.right ||
        localInp.sprint ||
        localInp.pass ||
        localInp.shoot ||
        localInp.loft ||
        localInp.through ||
        localInp.skill;
      if (changed || (anyHeld && now - lastInputSendTsRef.current > 85)) {
        lastSentInputRef.current = { ...localInp };
        lastInputSendTsRef.current = now;
        netClient.send({ type: 'input', input: localInp });
      }
      return;
    }

    if (cfg.mode === '2P') {
      // 1P (Home): WASD + F(pass) / G(shoot) / H(loft) / T(through) / R(skill) / ShiftLeft
      engine.input1 = {
        up: keys.has('KeyW') || Boolean(touch.up),
        down: keys.has('KeyS') || Boolean(touch.down),
        left: keys.has('KeyA') || Boolean(touch.left),
        right: keys.has('KeyD') || Boolean(touch.right),
        sprint: keys.has('ShiftLeft') || keys.has('KeyE') || Boolean(touch.sprint),
        pass: keys.has('KeyF') || Boolean(touch.pass),
        shoot: keys.has('KeyG') || keys.has('Space') || Boolean(touch.shoot),
        loft: keys.has('KeyH') || Boolean(touch.loft),
        through: keys.has('KeyT') || Boolean(touch.through),
        skill: keys.has('KeyR') || Boolean(touch.skill),
      };
      // 2P (Away): Arrow keys + ,(pass) / .(shoot) / /(loft) / L(through) / ;(skill) / Enter(sprint)
      engine.input2 = {
        up: keys.has('ArrowUp'),
        down: keys.has('ArrowDown'),
        left: keys.has('ArrowLeft'),
        right: keys.has('ArrowRight'),
        sprint: keys.has('ShiftRight') || keys.has('Enter'),
        pass: keys.has('Comma') || keys.has('Numpad1'),
        shoot: keys.has('Period') || keys.has('Numpad2'),
        loft: keys.has('Slash') || keys.has('Numpad3'),
        through: keys.has('KeyL') || keys.has('Numpad4'),
        skill: keys.has('Semicolon') || keys.has('Numpad0'),
      };
      return;
    }

    engine.input1 = readSinglePlayerInput(keys, touch, cfg.controlPreset);
  }, []);

  // Connect WebSocket when online lobby or online match is open
  useEffect(() => {
    if (!showOnlineLobby && !onlineActive && !room) return;
    netClient.connect();
    const unsubStatus = netClient.subscribeStatus((ok) => setWsConnected(ok));
    const unsubMsg = netClient.subscribe((msg) => {
      if (msg.type === 'pong') {
        setRttMs(netClient.rttMs);
        return;
      }
      if (msg.type === 'room_error') {
        setOnlineError(msg.message);
        return;
      }
      if (msg.type === 'queue_status') {
        setQueueWaiting(msg.waiting);
        setQueueCount(msg.count);
        if (msg.waiting) setOnlineError(null);
        return;
      }
      if (msg.type === 'room_state') {
        setRoom(msg.room);
        setOnlineSide(msg.room.youSide);
        onlineSideRef.current = msg.room.youSide;
        setOnlineError(null);

        if (msg.room.status === 'PLAYING') {
          const engine = engineRef.current;
          onlineActiveRef.current = true;
          setOnlineActive(true);
          setShowOnlineLobby(false);
          setOnlineMenuOpen(false);
          setRematchSent(false);
          setOpponentLeftMsg(null);
          recordedOnlineFinishRef.current = false;
          soccerAudio.unlock();

          if (engine) {
            const matchCfg: MatchConfig = {
              mode: '2P',
              homeTeamId: msg.room.settings.homeTeamId,
              awayTeamId: msg.room.settings.awayTeamId,
              difficulty: 'SEMI_PRO',
              durationSeconds: msg.room.settings.durationSeconds,
              formation: msg.room.settings.formation,
              stadiumTime: msg.room.settings.stadiumTime,
              controlPreset: configRef.current.controlPreset,
            };
            engine.remoteMode = true;
            engine.localSide = msg.room.youSide;
            engine.updateConfig(matchCfg);
            engine.phase = 'KICKOFF';
            engine.startNewMatch(matchCfg);
            engine.remoteMode = true;
            engine.localSide = msg.room.youSide;
            setHud(engine.getHudSnapshot());
          }
        }
        return;
      }
      if (msg.type === 'match_snapshot') {
        const engine = engineRef.current;
        if (!engine || !onlineActiveRef.current) return;
        const prevPhase = engine.phase;
        engine.applyServerSnapshot(msg.snap);
        // Only trigger an immediate React update on discrete phase changes;
        // routine HUD updates are cleanly throttled in the animation loop!
        if (prevPhase !== msg.snap.phase) {
          lastHudKeyRef.current = '';
          setHud(engine.getHudSnapshot());
        }

        // Record completed online match once into local match history
        if (msg.snap.phase === 'GAME_OVER' && !recordedOnlineFinishRef.current) {
          recordedOnlineFinishRef.current = true;
          const mySide = onlineSideRef.current;
          const pkHome = msg.snap.penalty
            ? msg.snap.penalty.homeResults.filter((r) => r === 'GOAL').length
            : undefined;
          const pkAway = msg.snap.penalty
            ? msg.snap.penalty.awayResults.filter((r) => r === 'GOAL').length
            : undefined;
          const now = new Date();
          const record: MatchRecord = {
            id: `on_${Date.now()}`,
            date: `${now.getMonth() + 1}/${now.getDate()}`,
            homeTeamId: engine.homeTeam.id,
            awayTeamId: engine.awayTeam.id,
            homeScore: msg.snap.hs,
            awayScore: msg.snap.as,
            pkHome,
            pkAway,
            mode: '2P',
            difficulty: configRef.current.difficulty,
            result:
              msg.snap.winner === mySide
                ? 'WIN'
                : msg.snap.winner === 'DRAW'
                ? 'DRAW'
                : 'LOSS',
          };
          setHistory(appendMatchRecord(record));
        }
        return;
      }
      if (msg.type === 'opponent_left') {
        if (onlineActiveRef.current) {
          setOpponentLeftMsg(msg.message);
        } else {
          setOnlineInfo(msg.message);
        }
      }
    });

    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, [showOnlineLobby, onlineActive, room]);

  // Clear ?room= query param cleanly once consumed on boot if desired? Keep it until leaving so reload stays smooth.

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const engine = new SoccerEngine(configRef.current, (result) => {
      if (onlineActiveRef.current) return;
      const cfg = configRef.current;
      const now = new Date();
      const dateStr = `${now.getMonth() + 1}/${now.getDate()}`;
      const record: MatchRecord = {
        id: `${Date.now()}`,
        date: dateStr,
        homeTeamId: cfg.homeTeamId,
        awayTeamId: cfg.awayTeamId,
        homeScore: result.homeScore,
        awayScore: result.awayScore,
        pkHome: result.pkHome,
        pkAway: result.pkAway,
        mode: cfg.mode,
        difficulty: cfg.difficulty,
        result: result.winner === 'home' ? 'WIN' : result.winner === 'away' ? 'LOSS' : 'DRAW',
      };
      setHistory(appendMatchRecord(record));
    });
    const renderer = new SoccerRenderer();
    engineRef.current = engine;
    rendererRef.current = renderer;
    setHud(engine.getHudSnapshot());

    let lastW = 0;
    let lastH = 0;
    let lastDpr = 0;
    const handleResize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width || window.innerWidth || document.documentElement.clientWidth || 1280));
      const h = Math.max(1, Math.round(rect.height || window.innerHeight || document.documentElement.clientHeight || 720));
      const rawDpr = window.devicePixelRatio || 1;
      const dpr = Math.min(rawDpr, w > 1280 ? 1.5 : 2);
      if (w === lastW && h === lastH && dpr === lastDpr) return;
      lastW = w;
      lastH = h;
      lastDpr = dpr;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    const onKeyDown = (e: KeyboardEvent) => {
      // Do not hijack typing inside inputs (nickname / room code)
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (onlineActiveRef.current) {
          setOnlineMenuOpen((v) => !v);
          return;
        }
        if (
          engine.phase !== 'TITLE' &&
          engine.phase !== 'GAME_OVER' &&
          engine.phase !== 'HALFTIME'
        ) {
          engine.togglePause();
          setHud(engine.getHudSnapshot());
        }
        return;
      }
      if (e.code === 'Enter' && engine.phase === 'HALFTIME') {
        if (onlineActiveRef.current) {
          netClient.send({ type: 'start_second_half' });
        } else {
          engine.startSecondHalf();
          setHud(engine.getHudSnapshot());
        }
        return;
      }
      keysRef.current.add(e.code);
      soccerAudio.unlock();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    const onBlur = () => {
      keysRef.current.clear();
      touchInputRef.current = {};
      if (onlineActiveRef.current) {
        const empty: InputState = {
          up: false,
          down: false,
          left: false,
          right: false,
          sprint: false,
          pass: false,
          shoot: false,
          loft: false,
          through: false,
          skill: false,
        };
        lastSentInputRef.current = empty;
        netClient.send({ type: 'input', input: empty });
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    let rafId = 0;
    let lastTime = performance.now();
    let hudAccum = 0;

    const loop = (now: number) => {
      try {
        const dt = (now - lastTime) / 1000;
        lastTime = now;

        // Re-sync canvas automatically if iframe/viewport resized without firing resize event
        handleResize();
        syncInputs();
        if (onlineActiveRef.current) {
          engine.stepRemoteVisuals(dt);
        } else {
          engine.step(dt);
        }
        renderer.render(ctx, engine, lastW, lastH);

        hudAccum += dt;
        if (hudAccum >= 0.1) {
          hudAccum = 0;
          const snap = engine.getHudSnapshot();
          const ah = snap.activeHomePlayer;
          const aa = snap.activeAwayPlayer;
          const pk = snap.penalty;
          const key = `${snap.phase}|${snap.half}|${snap.homeScore}:${snap.awayScore}|${snap.matchMinute}|${snap.addedMinutes}|${snap.noticeText ?? ''}|${snap.goalBanner ? snap.goalBanner.homeScore + '-' + snap.goalBanner.awayScore + '-' + snap.goalBanner.minute : ''}|${snap.canSkipSetPiece ? 1 : 0}|${snap.muted ? 1 : 0}|${ah ? ah.number + ':' + Math.round(ah.stamina / 4) : ''}|${aa ? aa.number + ':' + Math.round(aa.stamina / 4) : ''}|${pk ? pk.subPhase + ':' + pk.homeResults.length + ':' + pk.awayResults.length + ':' + pk.turnSide : ''}|${snap.winner ?? ''}`;
          if (key !== lastHudKeyRef.current) {
            lastHudKeyRef.current = key;
            setHud(snap);
          }
        }
      } catch (err) {
        console.error('Game loop error recovered:', err);
      } finally {
        rafId = requestAnimationFrame(loop);
      }
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [syncInputs]);

  const handleChangeConfig = useCallback(
    (next: MatchConfig) => {
      configRef.current = next;
      setConfig(next);
      engineRef.current?.updateConfig(next);
      persistPrefs(next, soccerAudio.isMuted());
    },
    [persistPrefs]
  );

  const handleStartMatch = useCallback(() => {
    soccerAudio.unlock();
    if (engineRef.current) {
      engineRef.current.remoteMode = false;
      engineRef.current.localSide = 'home';
      engineRef.current.startNewMatch(configRef.current);
      setHud(engineRef.current.getHudSnapshot());
    }
  }, []);

  const handleStartPenalties = useCallback(() => {
    soccerAudio.unlock();
    if (engineRef.current) {
      engineRef.current.remoteMode = false;
      engineRef.current.localSide = 'home';
      engineRef.current.startQuickPenalties(configRef.current);
      setHud(engineRef.current.getHudSnapshot());
    }
  }, []);

  const handleRestart = useCallback(() => {
    soccerAudio.unlock();
    if (onlineActiveRef.current) {
      setRematchSent(true);
      netClient.send({ type: 'request_rematch' });
      return;
    }
    if (engineRef.current?.isQuickPenaltyMode()) {
      engineRef.current.startQuickPenalties(configRef.current);
    } else {
      engineRef.current?.startNewMatch(configRef.current);
    }
    if (engineRef.current) setHud(engineRef.current.getHudSnapshot());
  }, []);

  const handleReturnTitle = useCallback(() => {
    if (onlineActiveRef.current || room) {
      netClient.send({ type: 'leave_room' });
      onlineActiveRef.current = false;
      setOnlineActive(false);
      setRoom(null);
      setOnlineMenuOpen(false);
      setRematchSent(false);
      setOpponentLeftMsg(null);
      setOnlineError(null);
      setOnlineInfo(null);
      lastSentInputRef.current = null;
      if (engineRef.current) {
        engineRef.current.remoteMode = false;
        engineRef.current.localSide = 'home';
        engineRef.current.updateConfig(configRef.current);
        engineRef.current.returnToTitle();
        setHud(engineRef.current.getHudSnapshot());
      }
      return;
    }
    engineRef.current?.returnToTitle();
    if (engineRef.current) setHud(engineRef.current.getHudSnapshot());
  }, [room]);

  const handleTogglePause = useCallback(() => {
    if (onlineActiveRef.current) {
      setOnlineMenuOpen((v) => !v);
      return;
    }
    engineRef.current?.togglePause();
    if (engineRef.current) setHud(engineRef.current.getHudSnapshot());
  }, []);

  const handleToggleMute = useCallback(() => {
    soccerAudio.unlock();
    const nextMuted = !soccerAudio.isMuted();
    soccerAudio.setMuted(nextMuted);
    persistPrefs(configRef.current, nextMuted);
    if (engineRef.current) setHud(engineRef.current.getHudSnapshot());
  }, [persistPrefs]);

  const handleStartSecondHalf = useCallback(() => {
    if (onlineActiveRef.current) {
      netClient.send({ type: 'start_second_half' });
      return;
    }
    engineRef.current?.startSecondHalf();
    if (engineRef.current) setHud(engineRef.current.getHudSnapshot());
  }, []);

  const handleSkipSetPiece = useCallback(() => {
    if (onlineActiveRef.current) {
      netClient.send({ type: 'skip_set_piece' });
      return;
    }
    engineRef.current?.skipSetPiece();
  }, []);

  const handleTouchInput = useCallback((patch: Partial<InputState>) => {
    soccerAudio.unlock();
    touchInputRef.current = { ...touchInputRef.current, ...patch };
  }, []);

  const handleChangePreset = useCallback(
    (p: ControlPreset) => {
      handleChangeConfig({ ...configRef.current, controlPreset: p });
    },
    [handleChangeConfig]
  );

  const handleClearHistory = useCallback(() => {
    clearMatchHistory();
    setHistory([]);
  }, []);

  // Online lobby handlers
  const handleChangeNickname = useCallback((name: string) => {
    setPlayerName(name);
    try {
      localStorage.setItem(NICKNAME_KEY, name);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleOpenOnline = useCallback(() => {
    soccerAudio.unlock();
    setOnlineError(null);
    setOnlineInfo(null);
    setOnlineTeamId(configRef.current.homeTeamId);
    setShowOnlineLobby(true);
    netClient.connect();
  }, []);

  const handleQuickMatch = useCallback(() => {
    setOnlineError(null);
    setOnlineInfo(null);
    netClient.send({
      type: 'quick_match',
      name: playerName.trim() || '플레이어',
      teamId: onlineTeamId,
    });
  }, [playerName, onlineTeamId]);

  const handleCancelQueue = useCallback(() => {
    netClient.send({ type: 'cancel_quick_match' });
    setQueueWaiting(false);
  }, []);

  const handleCreateRoom = useCallback(() => {
    setOnlineError(null);
    setOnlineInfo(null);
    netClient.send({
      type: 'create_room',
      name: playerName.trim() || '플레이어',
      teamId: onlineTeamId,
      settings: {
        homeTeamId: onlineTeamId,
        durationSeconds: configRef.current.durationSeconds,
        formation: configRef.current.formation,
        stadiumTime: configRef.current.stadiumTime,
      },
    });
  }, [playerName, onlineTeamId]);

  const handleJoinRoom = useCallback(
    (code: string) => {
      setOnlineError(null);
      setOnlineInfo(null);
      netClient.send({
        type: 'join_room',
        roomCode: code,
        name: playerName.trim() || '플레이어',
        teamId: onlineTeamId,
      });
    },
    [playerName, onlineTeamId]
  );

  const handleLeaveRoom = useCallback(() => {
    netClient.send({ type: 'leave_room' });
    setRoom(null);
    setOnlineInfo(null);
    setOnlineError(null);
    setQueueWaiting(false);
  }, []);

  const handleUpdateRoomTeam = useCallback((teamId: string) => {
    setOnlineTeamId(teamId);
    netClient.send({ type: 'update_team', teamId });
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<RoomSettings>) => {
    netClient.send({ type: 'update_settings', settings: patch });
  }, []);

  const handleToggleReady = useCallback((ready: boolean) => {
    netClient.send({ type: 'set_ready', ready });
  }, []);

  const handleStartOnlineMatch = useCallback(() => {
    soccerAudio.unlock();
    netClient.send({ type: 'start_match' });
  }, []);

  return (
    <div className="fixed inset-0 w-screen h-screen overflow-hidden bg-slate-950">
      {/* Live 60fps 2.5D Stadium & Pitch Canvas */}
      <canvas ref={canvasRef} className="block w-full h-full" />

      {/* Title Screen / Matchday Lobby over live AI-vs-AI match */}
      {!onlineActive && (!hud || hud.phase === 'TITLE') && (
        <TitleScreen
          config={config}
          muted={hud?.muted ?? soccerAudio.isMuted()}
          history={history}
          onChangeConfig={handleChangeConfig}
          onStartMatch={handleStartMatch}
          onStartPenalties={handleStartPenalties}
          onOpenOnline={handleOpenOnline}
          onToggleMute={handleToggleMute}
          onOpenControls={() => setShowControls(true)}
          onClearHistory={handleClearHistory}
        />
      )}

      {/* Active Match Broadcast HUD & Overlays */}
      {hud && (onlineActive || hud.phase !== 'TITLE') && (
        <GameHud
          hud={hud}
          isOnline={onlineActive}
          localSide={onlineSide}
          rttMs={rttMs}
          onlineMenuOpen={onlineMenuOpen}
          rematchSent={rematchSent}
          opponentLeftMsg={opponentLeftMsg}
          homePlayerName={room?.players.home?.name}
          awayPlayerName={room?.players.away?.name}
          onTogglePause={handleTogglePause}
          onToggleMute={handleToggleMute}
          onOpenControls={() => setShowControls(true)}
          onStartSecondHalf={handleStartSecondHalf}
          onRestart={handleRestart}
          onReturnTitle={handleReturnTitle}
          onSkipSetPiece={handleSkipSetPiece}
          onTouchInput={handleTouchInput}
        />
      )}

      {/* Online 1v1 Lobby Modal */}
      <OnlineLobby
        open={showOnlineLobby}
        connected={wsConnected}
        rttMs={rttMs}
        playerName={playerName}
        selectedTeamId={onlineTeamId}
        initialRoomCode={initialInviteCode.current}
        room={room}
        queueWaiting={queueWaiting}
        queueCount={queueCount}
        errorMsg={onlineError}
        infoMsg={onlineInfo}
        onChangeName={handleChangeNickname}
        onChangeLocalTeam={setOnlineTeamId}
        onQuickMatch={handleQuickMatch}
        onCancelQueue={handleCancelQueue}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onLeaveRoom={handleLeaveRoom}
        onUpdateRoomTeam={handleUpdateRoomTeam}
        onUpdateSettings={handleUpdateSettings}
        onToggleReady={handleToggleReady}
        onStartMatch={handleStartOnlineMatch}
        onClose={() => setShowOnlineLobby(false)}
      />

      {/* Controls Guide Modal */}
      <ControlsModal
        open={showControls}
        onClose={() => setShowControls(false)}
        preset={config.controlPreset}
        mode={onlineActive ? '1P' : config.mode}
        onChangePreset={handleChangePreset}
      />
    </div>
  );
}
