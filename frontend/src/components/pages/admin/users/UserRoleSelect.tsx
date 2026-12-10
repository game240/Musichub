import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Loader2 } from 'lucide-react';
import type { UserRole } from '../../../../types/auth';
import { Tooltip } from '../../../atoms/Tooltip';

export interface UserRoleSelectProps {
  currentRole: UserRole;
  isSelf: boolean;
  isUpdating: boolean;
  onRoleChange: (newRole: UserRole) => void;
}

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; desc: string }> = [
  { value: null, label: '일반 사용자', desc: '스트리밍 / 업로드 / 재생목록' },
  { value: 'DOWNLOADER', label: '다운로더', desc: '기본 기능 + 음원 다운로드' },
  { value: 'ADMIN', label: '최고 관리자', desc: '모든 권한 + 유저 관리' },
];

export const UserRoleSelect: React.FC<UserRoleSelectProps> = ({
  currentRole,
  isSelf,
  isUpdating,
  onRoleChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{
    top: number;
    right: number;
    openUpward: boolean;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    const handleViewportChange = () => {
      setIsOpen(false);
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleViewportChange, true);
      window.removeEventListener('resize', handleViewportChange);
    };
  }, [isOpen]);

  if (isSelf) {
    return (
      <Tooltip content="본인 계정의 관리자 권한은 해제할 수 없습니다." side="left">
        <span className="inline-flex items-center px-2.5 py-1 text-xs text-neutral-500 bg-white/[0.02] border border-white/[0.05] rounded-lg cursor-not-allowed whitespace-nowrap shrink-0">
          변경 불가 (본인)
        </span>
      </Tooltip>
    );
  }

  const selectedOption = ROLE_OPTIONS.find((opt) => opt.value === currentRole) || ROLE_OPTIONS[0];

  const handleToggle = () => {
    if (isOpen) {
      setIsOpen(false);
      return;
    }

    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;

    const spaceBelow = window.innerHeight - rect.bottom;
    const estimatedMenuHeight = 190;
    const openUpward = spaceBelow < estimatedMenuHeight && rect.top > estimatedMenuHeight;

    setMenuPosition({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      right: Math.max(12, window.innerWidth - rect.right),
      openUpward,
    });
    setIsOpen(true);
  };

  return (
    <div className="relative inline-block text-left">
      <button
        ref={triggerRef}
        type="button"
        disabled={isUpdating}
        onClick={handleToggle}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#121315] hover:bg-[#18191c] border border-white/[0.1] hover:border-white/[0.2] text-xs font-medium text-neutral-200 rounded-lg transition-all cursor-pointer disabled:opacity-50 disabled:cursor-wait whitespace-nowrap shrink-0"
      >
        {isUpdating ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5e6ad2] shrink-0" />
        ) : null}
        <span>{selectedOption.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-neutral-400 transition-transform shrink-0 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen &&
        menuPosition &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              top: menuPosition.top,
              right: menuPosition.right,
              transform: menuPosition.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className="fixed z-[90] w-52 bg-[#0f1011]/95 border border-white/[0.12] rounded-xl shadow-2xl p-1.5 flex flex-col gap-1 backdrop-blur-xl animate-in fade-in duration-150 text-left"
          >
            {ROLE_OPTIONS.map((opt) => {
              const isSelected = opt.value === currentRole;
              return (
                <button
                  key={opt.value ?? 'null'}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    setIsOpen(false);
                    if (opt.value !== currentRole) {
                      onRoleChange(opt.value);
                    }
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors flex flex-col gap-0.5 cursor-pointer ${
                    isSelected
                      ? 'bg-[#5e6ad2]/20 text-[#8590ea] font-medium'
                      : 'text-neutral-300 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="whitespace-nowrap">{opt.label}</span>
                    {isSelected ? (
                      <span className="text-[10px] text-[#8590ea] whitespace-nowrap shrink-0">
                        현재
                      </span>
                    ) : null}
                  </div>
                  <span className="text-[10px] text-neutral-500">{opt.desc}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
};
