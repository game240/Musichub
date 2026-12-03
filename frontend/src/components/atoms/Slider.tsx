import React from 'react';

export interface SliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  className?: string;
  disabled?: boolean;
  expandOnHover?: boolean;
}

export const Slider: React.FC<SliderProps> = ({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  className = '',
  disabled = false,
  expandOnHover = true,
}) => {
  const ratio = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
  // Align gradient fill stop with the center of the ~16px native range thumb
  const fillStop = `calc(8px + (100% - 16px) * ${ratio})`;

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange(Number(e.target.value));
  };

  return (
    <div className={`relative flex items-center w-full group ${className}`}>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={handleChange}
        className={`w-full h-1 bg-white/[0.08] rounded-full appearance-none cursor-pointer accent-[#5e6ad2] disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none ${
          expandOnHover ? 'transition-all duration-150 hover:h-1.5' : ''
        }`}
        style={{
          background: `linear-gradient(to right, #5e6ad2 0%, #5e6ad2 ${fillStop}, rgba(255, 255, 255, 0.12) ${fillStop}, rgba(255, 255, 255, 0.12) 100%)`,
        }}
      />
    </div>
  );
};
