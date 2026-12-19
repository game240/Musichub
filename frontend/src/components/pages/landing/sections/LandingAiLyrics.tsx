import React from 'react';
import { AudioLines, Pencil, Sparkles } from 'lucide-react';
import { cn } from '../../../../utils/cn';
import { AiLyricsMockup } from '../components/AiLyricsMockup';
import { useScrollReveal } from '../hooks/useScrollReveal';

export const LandingAiLyrics: React.FC = () => {
  const { ref, isVisible } = useScrollReveal();

  const highlights = [
    {
      icon: Sparkles,
      title: 'AI로 가사 자동 가져오기',
      desc: '일반 음원은 물론 라이브나 커버곡까지, 가사가 비어 있는 곡에 AI가 가사와 타임라인을 자동으로 채워줍니다.',
      badge: '원클릭 생성',
    },
    {
      icon: AudioLines,
      title: '오디오 분석 기반 가사 추론',
      desc: '파일명이 올바르지 않거나 등록된 가사가 없는 음원은 실제 오디오 구간을 분석해 가사와 타임라인을 구성합니다.',
      badge: '음원 기반',
    },
    {
      icon: Pencil,
      title: '원할 때 간편한 가사 편집',
      desc: '가져온 가사를 미리 확인한 뒤 적용하거나, 내 음원에 맞게 문구와 싱크를 가볍게 다듬을 수 있습니다.',
      badge: '자유로운 편집',
    },
  ];

  return (
    <section
      id="lyrics-sync"
      ref={ref}
      className={cn(
        'py-12 md:py-28 px-4 md:px-6 border-t border-white/6 bg-[#08090a] transition-all duration-700 ease-out',
        isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4',
      )}
    >
      <div className="max-w-6xl mx-auto">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-7 md:mb-16">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#5e6ad2]/30 bg-[#5e6ad2]/10 text-[#8590ed] text-xs font-medium mb-3">
            <Sparkles className="w-3 h-3 shrink-0" />
            <span>AI 가사 지원</span>
          </div>
          <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold text-white tracking-tight leading-tight break-keep">
            가사가 없는 소장 음원도,
            <br className="hidden sm:inline" /> AI로 가사를 찾아 함께 감상하세요.
          </h2>
          <p className="mt-2.5 md:mt-3 text-xs sm:text-sm md:text-base text-neutral-400 leading-relaxed break-keep">
            가사 파일을 따로 찾아 넣을 필요가 없습니다.{' '}
            <span className="text-[#8590ed] font-medium md:text-neutral-400 md:font-normal">
              AI 가사 찾기
            </span>
            로 가사를 채우고,{' '}
            <span className="text-[#8590ed] font-medium md:text-neutral-400 md:font-normal">
              실시간 싱크 뷰어
            </span>
            로 음악과 함께 바로 감상할 수 있습니다.
          </p>
        </div>

        {/* Capability Breakdown + Interactive Mockup */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-10 items-center">
          {/* Left: 3 Core Capabilities (hidden on mobile; highlighted in header copy) */}
          <div className="hidden md:flex lg:col-span-5 flex-col gap-3.5 order-2 lg:order-1">
            {highlights.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={idx}
                  className="group rounded-2xl border border-white/8 hover:border-white/16 bg-[#0e0f11] hover:bg-[#121316] p-5 transition-all duration-300"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-9 h-9 rounded-xl bg-[#5e6ad2]/10 border border-[#5e6ad2]/20 flex items-center justify-center text-[#8590ed] shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <h3 className="text-base font-semibold text-white tracking-tight break-keep">
                          {item.title}
                        </h3>
                        <span className="text-[10px] font-mono text-[#9aa5f8] bg-[#5e6ad2]/10 border border-[#5e6ad2]/20 px-2 py-0.5 rounded-full shrink-0">
                          {item.badge}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm text-neutral-400 leading-relaxed break-keep">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right: Interactive AI Lyrics Mockup */}
          <div className="lg:col-span-7 order-1 lg:order-2">
            <AiLyricsMockup />
          </div>
        </div>
      </div>
    </section>
  );
};
