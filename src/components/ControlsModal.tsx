import { X } from 'lucide-react';
import type { ControlPreset, GameMode } from '../game/types';

interface ControlsModalProps {
  open: boolean;
  onClose: () => void;
  preset: ControlPreset;
  mode: GameMode;
  onChangePreset: (p: ControlPreset) => void;
}

export function ControlsModal({
  open,
  onClose,
  preset,
  mode,
  onChangePreset,
}: ControlsModalProps) {
  if (!open) return null;

  const isFifa = preset === 'FIFA';

  const rows = isFifa
    ? [
        { key: '↑ ↓ ← →', attack: '이동 · 드리블', defend: '이동 · 수비 위치' },
        { key: 'S', attack: '짧은 패스 (길게 누르면 파워)', defend: '선수 전환' },
        { key: 'W', attack: '스루패스 (침투 패스)', defend: '—' },
        { key: 'D', attack: '슛 · 공중볼 헤딩 슛', defend: '스탠딩 태클' },
        { key: 'A', attack: '정확한 크로스 · 로빙 패스', defend: '슬라이딩 태클 · 헤딩 클리어' },
        { key: 'Q + D', attack: '감아차기 (커브 슛)', defend: '—' },
        { key: 'Q', attack: '개인기 · 바디페인팅', defend: '협력 수비 (길게 누르기)' },
        { key: 'E / Shift', attack: '전력 질주 (스태미나 소모)', defend: '전력 질주' },
        { key: 'ESC / P', attack: '일시정지', defend: '일시정지' },
      ]
    : [
        { key: 'W A S D', attack: '이동 · 드리블', defend: '이동 · 수비 위치' },
        { key: 'J', attack: '짧은 패스 (길게 누르면 파워)', defend: '선수 전환' },
        { key: 'I', attack: '스루패스 (침투 패스)', defend: '—' },
        { key: 'K / Space', attack: '슛 · 공중볼 헤딩 슛', defend: '스탠딩 태클' },
        { key: 'L', attack: '정확한 크로스 · 로빙 패스', defend: '슬라이딩 태클 · 헤딩 클리어' },
        { key: 'U + K', attack: '감아차기 (커브 슛)', defend: '—' },
        { key: 'U', attack: '개인기 · 바디페인팅', defend: '협력 수비 (길게 누르기)' },
        { key: 'Shift', attack: '전력 질주', defend: '전력 질주' },
        { key: 'ESC / P', attack: '일시정지', defend: '일시정지' },
      ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-slate-900/95 border border-white/15 rounded-xl p-6 text-white shadow-2xl animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/10">
          <h2 className="text-xl font-bold tracking-tight">조작 가이드</h2>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-800 rounded-lg">
              <button
                onClick={() => onChangePreset('FIFA')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  preset === 'FIFA'
                    ? 'bg-lime-400 text-slate-950 font-bold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                피파 키
              </button>
              <button
                onClick={() => onChangePreset('WASD')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  preset === 'WASD'
                    ? 'bg-lime-400 text-slate-950 font-bold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                WASD
              </button>
            </div>
            <button
              onClick={onClose}
              aria-label="닫기"
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="mt-4">
          <div className="grid grid-cols-12 text-xs font-medium text-slate-400 pb-2 border-b border-white/10">
            <div className="col-span-3">키</div>
            <div className="col-span-5">공격 시</div>
            <div className="col-span-4">수비 시</div>
          </div>
          <div className="divide-y divide-white/5 text-sm">
            {rows.map((r) => (
              <div key={r.key} className="grid grid-cols-12 py-2.5 items-center">
                <div className="col-span-3 font-display font-bold text-lime-300 tracking-wide text-base">
                  {r.key}
                </div>
                <div className="col-span-5 text-slate-100">{r.attack}</div>
                <div className="col-span-4 text-slate-300">{r.defend}</div>
              </div>
            ))}
          </div>
        </div>

        {mode === '2P' && (
          <div className="mt-4 pt-4 border-t border-white/10 text-xs text-slate-300 leading-relaxed">
            <strong className="text-sky-300 font-bold">2인 로컬 대전:</strong>{' '}
            1P(홈)는 <span className="font-semibold text-white">WASD + F(패스) / G(슛) / H(로빙) / T(스루) / R(개인기) / Shift(질주)</span>,
            2P(원정)는 <span className="font-semibold text-white">방향키 + ,(패스) / .(슛) / /(로빙) / L(스루) / ;(개인기) / Enter(질주)</span>로 플레이할 수 있습니다.
          </div>
        )}

        <div className="mt-5 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 bg-lime-400 hover:bg-lime-300 text-slate-950 font-bold text-sm rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            확인
          </button>
        </div>
      </div>
    </div>
  );
}
