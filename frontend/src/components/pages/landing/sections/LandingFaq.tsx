import React, { useState } from 'react';
import { ChevronDown, HelpCircle } from 'lucide-react';
import { cn } from '../../../../utils/cn';
import { useScrollReveal } from '../hooks/useScrollReveal';

export const LandingFaq: React.FC = () => {
  const { ref, isVisible } = useScrollReveal();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [showAllMobile, setShowAllMobile] = useState(false);

  const faqs = [
    {
      q: '담음은 정말 무료로 사용할 수 있나요?',
      a: '네, 100% 무료입니다. 신용카드 등록이나 추가 결제 없이 가입 즉시 10GB의 개인 보관함 공간이 평생 무료로 제공됩니다. 숨겨진 비용 없이 언제 어디서나 자유롭게 나만의 보관함을 만들어 보세요.',
    },
    {
      q: '기본 제공되는 10GB에는 대략 몇 곡 정도 저장할 수 있나요?',
      a: '일반 MP3 음원(곡당 약 5~10MB) 기준 약 1,000~2,000곡, 고음질 무손실 FLAC 음원(곡당 약 30~50MB) 기준 약 200~300곡 이상을 여유롭게 보관할 수 있습니다. 일상적인 개인 플레이리스트를 담기에 충분한 공간입니다.',
    },
    {
      q: '라이브 실황이나 미발매 커버 음원을 들으려면 어떻게 하나요?',
      a: '소장하고 계신 오디오 파일(MP3, M4A 등)을 담음 보관함에 드래그 앤 드롭으로 업로드하기만 하면 됩니다. 개인적으로 소장 중인 라이브 실황이나 미발매 커버 음원을 올려두면, 스마트폰 화면이 꺼져 있어도 끊김 없는 백그라운드 스트리밍으로 감상할 수 있습니다.',
    },
    {
      q: '어떤 오디오 파일 포맷을 지원하나요?',
      a: 'MP3, FLAC, M4A, WAV, OGG 등 현대 웹 표준 및 브라우저에서 지원하는 대부분의 주요 오디오 포맷을 지원합니다. 특히 고음질 FLAC 음원도 브라우저 네이티브 기술로 끊김 없이 스트리밍 재생할 수 있습니다.',
    },
    {
      q: '모바일 스마트폰이나 태블릿에서도 사용할 수 있나요?',
      a: '물론입니다. 별도의 앱을 스토어에서 내려받을 필요 없이, 모바일 크롬이나 사파리 브라우저로 접속하면 반응형 웹 플레이어가 실행됩니다. 화면이 잠겨 있거나 다른 앱을 사용할 때도 MediaSession API 기반 백그라운드 재생 및 잠금화면 컨트롤을 지원합니다.',
    },
    {
      q: '내가 업로드한 음악 파일은 다른 사람에게 공개되나요?',
      a: '절대 공개되지 않습니다. 담음은 순수한 개인 클라우드 보관함(Personal Locker)입니다. 업로드된 파일은 사용자 고유 ID 기반으로 격리된 스토리지에 암호화되어 저장되며, 본인 계정 외에는 다른 사용자나 외부에 노출되지 않습니다.',
    },
    {
      q: '가사가 없는 커버곡이나 소장 음원에도 가사를 볼 수 있나요?',
      a: '네. 보유한 음원에 가사가 없더라도 보관함에서 AI 가사 찾기 기능으로 가사를 자동으로 가져올 수 있으며, 재생에 맞춰 실시간으로 보거나 직접 다듬을 수 있습니다.',
    },
    {
      q: '오디오 파일의 태그나 앨범 커버를 직접 수정할 수 있나요?',
      a: '네. 라이브러리 목록에서 곡 제목, 아티스트, 앨범명을 언제든지 인라인으로 편집할 수 있으며, 수정한 정보와 앨범 아트는 클라우드 원본 음원 태그에도 자동으로 안전하게 반영됩니다.',
    },
  ];

  return (
    <section
      id="faq"
      ref={ref}
      className={cn(
        'py-12 md:py-28 px-4 md:px-6 border-t border-white/6 bg-[#08090a] transition-all duration-700 ease-out',
        isVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4',
      )}
    >
      <div className="max-w-3xl mx-auto">
        {/* Section Header */}
        <div className="text-center mb-7 md:mb-12">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-white/[0.08] bg-white/[0.03] text-neutral-300 text-xs font-medium mb-3">
            <HelpCircle className="w-3.5 h-3.5 text-[#5e6ad2]" />
            <span>Frequently Asked Questions</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
            자주 묻는 질문
          </h2>
          <p className="mt-2 text-xs sm:text-sm text-neutral-400">
            담음 이용 및 보안에 대해 궁금한 점을 확인하세요.
          </p>
        </div>

        {/* Accordion List */}
        <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-2xl bg-[#0d0e10] overflow-hidden">
          {faqs.map((faq, idx) => {
            const isOpen = openIndex === idx;
            const hiddenOnMobile = !showAllMobile && idx >= 4;
            return (
              <div
                key={idx}
                className={`transition-colors hover:bg-white/[0.01] ${hiddenOnMobile ? 'hidden md:block' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="w-full py-3.5 md:py-4.5 px-4 md:px-6 flex items-center justify-between text-left gap-4"
                >
                  <span className="text-xs sm:text-sm md:text-base font-medium text-white tracking-tight">
                    {faq.q}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-neutral-400 flex-shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-white' : ''
                    }`}
                  />
                </button>

                {isOpen ? (
                  <div className="px-4 md:px-6 pb-4 md:pb-5 text-xs md:text-sm text-neutral-400 leading-relaxed font-normal animate-fadeIn">
                    {faq.a}
                  </div>
                ) : null}
              </div>
            );
          })}

          {faqs.length > 4 ? (
            <button
              type="button"
              onClick={() => setShowAllMobile((prev) => !prev)}
              className="md:hidden w-full py-3 text-xs font-medium text-neutral-400 hover:text-white bg-white/[0.01] transition-colors"
            >
              {showAllMobile ? '질문 접기' : `질문 더보기 (+${faqs.length - 4})`}
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
};
