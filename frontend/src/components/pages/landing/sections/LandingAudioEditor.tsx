import React from 'react';
import { Scissors, Sliders, Volume2 } from 'lucide-react';
import { AudioEditorMockup } from '../components/AudioEditorMockup';
import { useScrollReveal } from '../hooks/useScrollReveal';

export const LandingAudioEditor: React.FC = () => {
  const { ref, isVisible } = useScrollReveal();

  const highlights = [
    {
      icon: Scissors,
      title: '파형 기반 앞뒤 구간 자르기',
      desc: '시각화된 파형을 보며 라이브 공연의 앞뒤 멘트나 불필요한 무음 구간을 잘라내고 원하는 구간만 깔끔하게 남깁니다.',
      badge: '원하는 구간만',
    },
    {
      icon: Volume2,
      title: '음량 증폭 및 감쇠',
      desc: '작게 녹음된 커버곡이나 데모 파일의 볼륨을 선명하게 키우거나, 곡마다 들쭉날쭉한 음량 차이를 균일하게 맞춥니다.',
      badge: '균일한 볼륨 보정',
    },
    {
      icon: Sliders,
      title: '부드러운 페이드 인·아웃',
      desc: '트랙의 시작과 끝에 최대 5초까지 페이드 인·아웃을 적용해, 곡이 갑작스럽게 시작하거나 끊기지 않도록 자연스럽게 다듬습니다.',
      badge: '부드러운 곡 전환',
    },
  ];

  return (
    <section
      id="audio-editor"
      ref={ref}
      className={`py-12 md:py-28 px-4 md:px-6 border-t border-white/[0.06] bg-[#090a0b] transition-all duration-700 ease-out ${
        isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
      }`}
    >
      <div className="max-w-6xl mx-auto">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-7 md:mb-16">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#5e6ad2]/30 bg-[#5e6ad2]/10 text-[#8590ed] text-xs font-medium mb-3">
            <Scissors className="w-3 h-3 shrink-0" />
            <span>브라우저 내장 오디오 편집기</span>
          </div>
          <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold text-white tracking-tight leading-tight break-keep">
            라이브 앞뒤 멘트 컷부터 음량 증폭까지,
            <br className="hidden sm:inline" /> 브라우저에서 바로 다듬으세요.
          </h2>
          <p className="mt-2.5 md:mt-3 text-xs sm:text-sm md:text-base text-neutral-400 leading-relaxed break-keep">
            별도의 편집 프로그램을 켜고 다시 업로드할 필요가 없습니다. 보관함 속 음원을{' '}
            <span className="text-[#8590ed] font-medium md:text-neutral-400 md:font-normal">
              파형으로 보며 자르기
            </span>
            ,{' '}
            <span className="text-[#8590ed] font-medium md:text-neutral-400 md:font-normal">
              볼륨 조절
            </span>
            ,{' '}
            <span className="text-[#8590ed] font-medium md:text-neutral-400 md:font-normal">
              페이드 효과
            </span>
            까지 한 번에 처리할 수 있습니다.
          </p>
        </div>

        {/* Interactive Mockup + Capability Breakdown */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-10 items-center">
          {/* Left: Interactive Editor Preview */}
          <div className="lg:col-span-7">
            <AudioEditorMockup />
          </div>

          {/* Right: 3 Core Capabilities (hidden on mobile; highlighted in header copy) */}
          <div className="hidden md:flex lg:col-span-5 flex-col gap-3.5">
            {highlights.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={idx}
                  className="group rounded-2xl border border-white/[0.08] hover:border-white/[0.16] bg-[#0e0f11] hover:bg-[#121316] p-5 transition-all duration-300"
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
        </div>
      </div>
    </section>
  );
};
