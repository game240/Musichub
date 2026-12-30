import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { Button } from './Button';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

const MOBILE_MEDIA_QUERY = '(max-width: 767px)';

export function InstallAppButton() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(
    () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      ('standalone' in navigator && Boolean(navigator.standalone)),
  );
  const [isIOS] = useState(() => /iphone|ipad|ipod/i.test(navigator.userAgent));
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE_MEDIA_QUERY).matches);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY);
    const updateMobileState = () => setIsMobile(mediaQuery.matches);

    function handleBeforeInstallPrompt(event: Event) {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    }

    function handleAppInstalled() {
      setInstallPrompt(null);
      setIsStandalone(true);
    }

    mediaQuery.addEventListener('change', updateMobileState);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      mediaQuery.removeEventListener('change', updateMobileState);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  if (!isMobile || isStandalone || dismissed) return null;

  async function install() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  return (
    <div className="fixed inset-x-4 bottom-20 z-40 md:hidden">
      <section
        className="relative rounded-2xl border border-white/10 bg-[#151619] p-4 pr-12 shadow-[0_10px_30px_rgba(0,0,0,0.35)]"
        aria-label="앱 설치 안내"
      >
        <button
          type="button"
          className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-lg text-neutral-400 transition-colors hover:bg-white/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5e6ad2] focus-visible:ring-offset-2 focus-visible:ring-offset-[#151619]"
          onClick={() => setDismissed(true)}
          aria-label="앱 설치 안내 닫기"
        >
          <X size={16} aria-hidden="true" />
        </button>
        <strong className="block text-sm font-semibold text-white">앱으로 사용해 보세요</strong>
        {installPrompt ? (
          <>
            <p className="m-0 mt-1 text-xs text-neutral-400">
              홈 화면에 추가하면 더 빠르게 열 수 있어요.
            </p>
            <Button className="mt-3 min-h-9 px-3 py-2 text-xs" onClick={install}>
              <Download size={15} aria-hidden="true" />앱 설치
            </Button>
          </>
        ) : isIOS ? (
          <p className="m-0 mt-1 text-xs leading-5 text-neutral-400">
            Safari의 공유 버튼을 누른 뒤 <strong>홈 화면에 추가</strong>를 선택하세요.
          </p>
        ) : (
          <p className="m-0 mt-1 text-xs leading-5 text-neutral-400">
            브라우저 메뉴에서 <strong>홈 화면에 추가</strong> 또는 <strong>앱 설치</strong>를
            선택하세요.
          </p>
        )}
      </section>
    </div>
  );
}
