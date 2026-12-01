import React, { useState } from 'react';
import { Modal } from '../../organisms/Modal';
import { Input } from '../../atoms/Input';
import { Button } from '../../atoms/Button';

export interface PlaylistFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: 'create' | 'edit';
  initialName?: string;
  initialDescription?: string | null;
  isSubmitting?: boolean;
  onSubmit: (values: { name: string; description: string | null }) => Promise<void> | void;
}

interface PlaylistFormContentProps {
  mode: 'create' | 'edit';
  initialName: string;
  initialDescription: string | null;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (values: { name: string; description: string | null }) => Promise<void> | void;
}

const PlaylistFormContent: React.FC<PlaylistFormContentProps> = ({
  mode,
  initialName,
  initialDescription,
  isSubmitting,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription ?? '');
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('플레이리스트 이름을 입력해 주세요.');
      return;
    }
    if (trimmed.length > 120) {
      setNameError('플레이리스트 이름은 최대 120자까지 입력할 수 있습니다.');
      return;
    }
    setNameError(undefined);

    const cleanDesc = description.trim();
    await onSubmit({
      name: trimmed,
      description: cleanDesc ? cleanDesc : null,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label
          htmlFor="playlist-name-input"
          className="block text-xs font-medium text-neutral-300 mb-1.5"
        >
          이름 <span className="text-red-400">*</span>
        </label>
        <Input
          id="playlist-name-input"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (nameError) setNameError(undefined);
          }}
          placeholder="예: 새벽 드라이브 믹스"
          maxLength={120}
          error={nameError}
          autoFocus
          disabled={isSubmitting}
        />
      </div>

      <div>
        <label
          htmlFor="playlist-desc-input"
          className="block text-xs font-medium text-neutral-300 mb-1.5"
        >
          설명 <span className="text-neutral-500 font-normal">(선택)</span>
        </label>
        <textarea
          id="playlist-desc-input"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="플레이리스트 분위기나 메모를 적어보세요."
          maxLength={500}
          rows={3}
          disabled={isSubmitting}
          className="w-full bg-[#0f1011] border border-white/[0.08] rounded-lg px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#5e6ad2] focus:ring-1 focus:ring-[#5e6ad2] transition-all duration-150 resize-none"
        />
        <div className="mt-1 text-right text-[11px] text-neutral-500">{description.length}/500</div>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
          취소
        </Button>
        <Button type="submit" variant="primary" isLoading={isSubmitting}>
          {mode === 'create' ? '만들기' : '저장'}
        </Button>
      </div>
    </form>
  );
};

export const PlaylistFormModal: React.FC<PlaylistFormModalProps> = ({
  isOpen,
  onClose,
  mode,
  initialName = '',
  initialDescription = '',
  isSubmitting = false,
  onSubmit,
}) => {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={mode === 'create' ? '새 플레이리스트 만들기' : '플레이리스트 정보 수정'}
      maxWidth="sm"
    >
      {isOpen ? (
        <PlaylistFormContent
          mode={mode}
          initialName={initialName}
          initialDescription={initialDescription}
          isSubmitting={isSubmitting}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </Modal>
  );
};
