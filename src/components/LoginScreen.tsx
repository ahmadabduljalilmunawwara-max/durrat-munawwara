import React, { useState, useEffect } from 'react';
import { db } from '../lib/firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  Loader2,
  AlertCircle,
  Sun,
  Moon,
  X,
  ShieldCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import { AboutApp } from './AboutApp';
import { CompanyLogo } from './CompanyLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginScreenProps {
  onGoogleLogin: () => Promise<unknown> | unknown;
  sessionMessage?: string;
  onClearSessionMessage?: () => void;
}

const THEME_STORAGE_KEY = 'dmtc_login_theme';

// ============================================================================
// روابط صور اللوحتين الجانبيتين (سهلة الاستبدال بصورك الخاصة)
// ============================================================================
const RIGHT_PANEL_IMAGES = [
  '/images/login/haram-1.webp',
  '/images/login/haram-2.webp',
  '/images/login/haram-3.webp',
];

const LEFT_PANEL_IMAGES = [
  '/images/login/buses-1.webp',
  '/images/login/buses-2.webp',
  '/images/login/buses-3.webp',
];

interface LoginSidePanelProps {
  images: string[];
  caption: string;
  isDark: boolean;
  enabled: boolean;
  className?: string;
}

function LoginSidePanel({ images, caption, isDark, enabled, className = '' }: LoginSidePanelProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [shouldLoadRest, setShouldLoadRest] = useState(false);
  const [loadedMap, setLoadedMap] = useState<Record<number, boolean>>({});
  const [pendingIndex, setPendingIndex] = useState<number | null>(null);

  const markLoaded = (idx: number) => {
    setLoadedMap((prev) => (prev[idx] ? prev : { ...prev, [idx]: true }));
  };

  // Defer loading images 2..N until after first paint & first image loaded
  useEffect(() => {
    if (!enabled || images.length <= 1) return;
    if (!loadedMap[0]) {
      const fallback = window.setTimeout(() => setShouldLoadRest(true), 2500);
      return () => window.clearTimeout(fallback);
    }

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => setShouldLoadRest(true), { timeout: 1500 });
      return () => win.cancelIdleCallback?.(id);
    }

    const timer = window.setTimeout(() => setShouldLoadRest(true), 400);
    return () => window.clearTimeout(timer);
  }, [enabled, images.length, loadedMap]);

  // If a transition was waiting for an image to finish loading, switch now
  useEffect(() => {
    if (pendingIndex !== null && loadedMap[pendingIndex]) {
      setActiveIndex(pendingIndex);
      setPendingIndex(null);
    }
  }, [pendingIndex, loadedMap]);

  // Auto-advance only if the next image is completely loaded
  useEffect(() => {
    if (!enabled || images.length <= 1) return;
    const timer = window.setInterval(() => {
      const nextIdx = (activeIndex + 1) % images.length;
      if (loadedMap[nextIdx]) {
        setActiveIndex(nextIdx);
      } else {
        setShouldLoadRest(true);
        setPendingIndex(nextIdx);
      }
    }, 7000);
    return () => window.clearInterval(timer);
  }, [enabled, images.length, activeIndex, loadedMap]);

  const handleSelectSlide = (idx: number) => {
    if (idx === activeIndex) return;
    if (loadedMap[idx]) {
      setActiveIndex(idx);
      setPendingIndex(null);
    } else {
      setShouldLoadRest(true);
      setPendingIndex(idx);
    }
  };

  if (!enabled) return null;

  return (
    <aside
      aria-label={caption}
      className={`w-full h-[80vh] max-h-[680px] min-[1600px]:h-[82vh] min-[1600px]:max-h-[820px] rounded-[24px] overflow-hidden relative shadow-xl border border-white/10 select-none bg-[#0f172a] ${className}`}
    >
      {/* Progressive Photos: load first image immediately, defer the rest */}
      {images.map((src, idx) => {
        const shouldMount =
          idx === 0 || shouldLoadRest || pendingIndex === idx || Boolean(loadedMap[idx]);
        if (!shouldMount) return null;
        return (
          <img
            key={src}
            ref={(el) => {
              if (el && el.complete && el.naturalWidth > 0 && !loadedMap[idx]) {
                markLoaded(idx);
              }
            }}
            src={src}
            alt={caption}
            loading="eager"
            decoding="async"
            onLoad={() => markLoaded(idx)}
            className={`absolute inset-0 w-full h-full object-cover transition-all duration-1000 ease-in-out ${
              idx === activeIndex && (loadedMap[idx] || idx === 0)
                ? 'opacity-100 scale-100'
                : 'opacity-0 scale-[1.02]'
            } ${isDark ? 'brightness-75' : 'brightness-95'}`}
          />
        );
      })}

      {/* Navy 35% Semi-Transparent Overlay + Bottom Contrast Gradient */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[#1e3a8a]/35 pointer-events-none"
      />
      <div
        aria-hidden="true"
        className={`absolute inset-0 pointer-events-none ${
          isDark
            ? 'bg-gradient-to-t from-[#020617]/90 via-[#0f172a]/30 to-[#0f172a]/20'
            : 'bg-gradient-to-t from-[#0f172a]/85 via-[#1e3a8a]/15 to-transparent'
        }`}
      />

      {/* Bottom Caption & Slide Indicators */}
      <div className="absolute inset-x-0 bottom-0 p-[var(--space-6)] z-10 flex flex-col items-start gap-[var(--space-3)]">
        <p className="font-display text-white text-xl xl:text-2xl font-black leading-snug drop-shadow-md [text-wrap:balance]">
          {caption}
        </p>

        {/* Small Indicator Dots */}
        <div className="flex items-center gap-[var(--space-2)]" role="tablist" aria-label="اختيار الصورة">
          {images.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleSelectSlide(idx)}
              aria-label={`الصورة ${idx + 1}`}
              aria-selected={idx === activeIndex}
              className={`h-1.5 rounded-full transition-all duration-500 cursor-pointer ${
                idx === activeIndex
                  ? 'w-6 bg-amber-400'
                  : 'w-2 bg-white/50 hover:bg-white/80'
              }`}
            />
          ))}
        </div>
      </div>
    </aside>
  );
}

function isNetworkOrOfflineError(err: any): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const code = String(err?.code || '').toLowerCase();
  const message = String(err?.message || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'auth/network-request-failed' ||
    message.includes('offline') ||
    message.includes('network') ||
    message.includes('failed to fetch') ||
    message.includes('unavailable')
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-6 h-6 shrink-0" aria-hidden="true">
      <path
        fill="#FFFFFF"
        d="M21.805 10.023H12.18v3.955h5.52c-.238 1.28-.96 2.363-2.043 3.09v2.565h3.307c1.935-1.78 3.05-4.406 3.05-7.535 0-.71-.065-1.404-.209-2.075z"
      />
      <path
        fill="#FDE68A"
        d="M12.18 22c2.765 0 5.084-.915 6.778-2.48l-3.307-2.565c-.916.615-2.088.978-3.471.978-2.67 0-4.93-1.802-5.738-4.225H3.024v2.646C4.71 19.705 8.176 22 12.18 22z"
      />
      <path
        fill="#E2E8F0"
        d="M6.442 13.708A5.995 5.995 0 0 1 6.13 12c0-.593.106-1.168.312-1.708V7.646H3.024A9.992 9.992 0 0 0 2 12c0 1.613.386 3.14 1.024 4.354l3.418-2.646z"
      />
      <path
        fill="#FFFFFF"
        d="M12.18 6.067c1.503 0 2.852.517 3.914 1.53l2.936-2.935C17.258 3.005 14.94 2 12.18 2 8.176 2 4.71 4.295 3.024 7.646l3.418 2.646c.808-2.423 3.068-4.225 5.738-4.225z"
      />
    </svg>
  );
}

export function LoginScreen({
  onGoogleLogin,
  sessionMessage,
  onClearSessionMessage,
}: LoginScreenProps) {
  // Theme state: saved choice in localStorage, otherwise follow device preference
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });

  const [formError, setFormError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [appLogo, setAppLogo] = useState('');
  const [showAbout, setShowAbout] = useState(false);

  // Breakpoints for lazy loading side-panel images:
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(min-width: 1024px)').matches;
  });
  const [isXlDesktop, setIsXlDesktop] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(min-width: 1280px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mqDesktop = window.matchMedia('(min-width: 1024px)');
    const mqXl = window.matchMedia('(min-width: 1280px)');
    const handleDesktopChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    const handleXlChange = (e: MediaQueryListEvent) => setIsXlDesktop(e.matches);
    setIsDesktop(mqDesktop.matches);
    setIsXlDesktop(mqXl.matches);
    mqDesktop.addEventListener('change', handleDesktopChange);
    mqXl.addEventListener('change', handleXlChange);
    return () => {
      mqDesktop.removeEventListener('change', handleDesktopChange);
      mqXl.removeEventListener('change', handleXlChange);
    };
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', isDark);
    }
  }, [isDark]);

  // Sync with OS theme changes if user hasn't manually chosen one
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      try {
        const saved = localStorage.getItem(THEME_STORAGE_KEY);
        if (!saved) {
          setIsDark(e.matches);
        }
      } catch {
        setIsDark(e.matches);
      }
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'settings', 'branding'),
      (snap) => {
        if (snap.exists()) {
          setAppLogo(snap.data().logoUrl || '');
        }
      },
      (err) => {
        console.warn('Branding fetch warning:', err);
      }
    );
    return unsub;
  }, []);

  const handleGoogleClick = async () => {
    if (isLoading) return;
    setFormError('');

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setFormError('تعذّر الاتصال، تحقق من الإنترنت');
      return;
    }

    setIsLoading(true);
    try {
      await onGoogleLogin();
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setFormError('');
      } else if (code === 'auth/popup-blocked') {
        setFormError('تم حظر نافذة تسجيل الدخول المنبثقة. يرجى السماح بالنوافذ المنبثقة والمحاولة مرة أخرى.');
      } else if (isNetworkOrOfflineError(err)) {
        setFormError('تعذّر الاتصال، تحقق من الإنترنت');
      } else {
        setFormError('تعذّر تسجيل الدخول بحساب Google. يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="min-h-dvh relative flex flex-col p-[var(--space-4)] sm:p-[var(--space-6)] overflow-x-hidden transition-colors duration-300 bg-[var(--bg)] text-[var(--text)]"
      dir="rtl"
    >
      {/* Fixed Decorative Background Layer (prevents 128px overflow from ambient auras) */}
      <div aria-hidden="true" className="fixed inset-0 overflow-hidden pointer-events-none select-none">
        {/* Subtle Islamic Geometric Pattern Overlay (4-6% opacity) */}
        <div
          className={`absolute inset-0 ${
            isDark ? 'text-blue-200 opacity-[0.05]' : 'text-blue-950 opacity-[0.05]'
          }`}
        >
        <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern
              id="islamic-geometric-pattern"
              width="72"
              height="72"
              patternUnits="userSpaceOnUse"
            >
              <rect
                x="14"
                y="14"
                width="44"
                height="44"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
              />
              <rect
                x="14"
                y="14"
                width="44"
                height="44"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
                transform="rotate(45 36 36)"
              />
              <circle
                cx="36"
                cy="36"
                r="10"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
              />
              <path
                d="M0 36 L14 36 M58 36 L72 36 M36 0 L36 14 M36 58 L36 72"
                stroke="currentColor"
                strokeWidth="1"
              />
              <path
                d="M0 0 L14 14 M72 0 L58 14 M0 72 L14 58 M72 72 L58 58"
                stroke="currentColor"
                strokeWidth="0.9"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#islamic-geometric-pattern)" />
        </svg>
      </div>

      {/* Background Brand Ambient Auras */}
      <div
        aria-hidden="true"
        className={`absolute -top-32 -right-32 w-96 h-96 rounded-full blur-3xl pointer-events-none transition-colors duration-300 ${
          isDark ? 'bg-amber-500/15' : 'bg-amber-200/35'
        }`}
      />
      <div
        aria-hidden="true"
        className={`absolute -bottom-32 -left-32 w-96 h-96 rounded-full blur-3xl pointer-events-none transition-colors duration-300 ${
          isDark ? 'bg-blue-600/20' : 'bg-blue-400/20'
        }`}
      />
        <div
          className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[32rem] h-[32rem] rounded-full blur-3xl transition-colors duration-300 ${
            isDark ? 'bg-blue-700/15' : 'bg-blue-200/20'
          }`}
        />
      </div>

      {/* Dark Mode Toggle Button in Corner */}
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={isDark ? 'تفعيل الوضع النهاري' : 'تفعيل الوضع الليلي'}
        title={isDark ? 'الوضع النهاري' : 'الوضع الليلي'}
        className="fixed top-4 left-4 z-30 w-11 h-11 rounded-full flex items-center justify-center border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-subtle)] shadow-md transition-all cursor-pointer"
      >
        {isDark ? <Sun size={18} className="text-[var(--gold)]" /> : <Moon size={18} />}
      </button>

      {showAbout ? (
        <div className="my-auto w-full max-w-4xl mx-auto relative z-10 pt-[var(--space-4)]">
          <AboutApp onBack={() => setShowAbout(false)} />
        </div>
      ) : (
        <div className="my-auto w-full max-w-[480px] lg:max-w-none mx-auto relative z-10 grid grid-cols-1 lg:grid-cols-[minmax(0,340px)_minmax(440px,480px)] xl:grid-cols-[minmax(0,360px)_minmax(440px,480px)_minmax(0,360px)] min-[1600px]:grid-cols-[minmax(0,440px)_minmax(440px,480px)_minmax(0,440px)]! lg:gap-[var(--space-8)] min-[1600px]:gap-10! items-center justify-center">
          {/* Right Panel (RTL first column) - Haram / Masjid Nabawi (visible >= 1024px) */}
          <LoginSidePanel
            images={RIGHT_PANEL_IMAGES}
            caption={'خدمة ضيوف الرحمن شرف\u00A0لنا'}
            isDark={isDark}
            enabled={isDesktop}
            className="hidden lg:block"
          />

          {/* Center Column: Login Card */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-[480px] mx-auto relative z-10"
          >
            <div
              className={`w-full rounded-[2.25rem] shadow-2xl border overflow-hidden relative transition-colors duration-300 bg-[var(--surface)] border-[var(--border)] ${
                isDark ? 'shadow-black/50' : 'shadow-blue-900/10'
              }`}
            >
              {/* Top Brand Accent (Flat Primary Blue) */}
              <div className="h-1.5 w-full bg-[var(--primary)]" />

              {/* Seasonal Top Status Bar (14px) */}
              <div className="px-[var(--space-4)] lg:px-[var(--space-8)] py-[var(--space-3)] border-b border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text)] flex items-center justify-between gap-[var(--space-2)] text-[14px] font-bold transition-colors">
                <span className="font-black text-[var(--primary)]">
                  موسم حج 1448هـ
                </span>
                <span className="inline-flex items-center gap-[var(--space-2)]">
                  <span className="w-2 h-2 rounded-full bg-[var(--success)] animate-pulse shrink-0" />
                  <span className="text-[var(--success)]">
                    النظام يعمل بشكل طبيعي
                  </span>
                </span>
              </div>

              <div className="p-[var(--space-5)] sm:p-[var(--space-6)]">
                {/* Header: White circular logo (112px) with soft shadow + Title (28px) */}
                <div className="text-center mb-[var(--space-5)]">
                  <div className="mb-[var(--space-4)] flex justify-center">
                    <div className="w-[128px] h-[128px] rounded-full bg-white shadow-[0_10px_30px_-8px_rgba(15,23,42,0.18)] flex items-center justify-center p-[var(--space-2)] overflow-hidden">
                      {appLogo ? (
                        <img
                          src={appLogo}
                          alt="درة المنورة للنقل"
                          className="w-[110px] h-[110px] object-contain select-none"
                        />
                      ) : (
                        <CompanyLogo size="110px" />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-center mb-[var(--space-2)]">
                    <h1 className="text-[28px] leading-tight font-black tracking-tight text-[var(--text)]">
                      درة المنورة للنقل
                    </h1>
                  </div>
                  <p className="text-center text-[15px] font-bold tracking-wide text-[var(--primary)]">
                    نظام إدارة حركة الحافلات والعمليات
                  </p>
                </div>

                {sessionMessage && (
                  <div
                    role="alert"
                    className={`mb-[var(--space-5)] p-[var(--space-3)] rounded-2xl border flex items-center justify-between gap-[var(--space-3)] text-sm font-black ${
                      isDark
                        ? 'bg-amber-950/60 border-amber-700 text-amber-200'
                        : 'bg-amber-50 border-amber-300 text-amber-900'
                    }`}
                  >
                    <div className="flex items-center gap-[var(--space-2)] min-w-0">
                      <AlertCircle size={18} className="text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>{sessionMessage}</span>
                    </div>
                    {onClearSessionMessage && (
                      <button
                        type="button"
                        onClick={onClearSessionMessage}
                        aria-label="إغلاق التنبيه"
                        className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0 cursor-pointer"
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>
                )}

                {/* Compact One-Line Guidance Copy */}
                <div className="mb-[var(--space-5)] px-[var(--space-3)] sm:px-[var(--space-4)] py-[var(--space-3)] rounded-xl bg-[var(--surface-subtle)] border border-[var(--border)] flex items-center justify-center gap-[var(--space-2)]">
                  <ShieldCheck size={18} className="text-[var(--primary)] shrink-0" aria-hidden="true" />
                  <p className="text-[13.5px] sm:text-[14.5px] font-bold leading-snug text-[var(--text)] text-center">
                    سجّل دخولك بحساب Google المعتمد لدى المدير العام
                  </p>
                </div>

                {/* Prominent Google Sign-In Button */}
                <button
                  type="button"
                  onClick={handleGoogleClick}
                  disabled={isLoading}
                  aria-busy={isLoading}
                  className="w-full min-h-[60px] h-[60px] py-[var(--space-3)] px-[var(--space-5)] bg-gradient-to-r from-[var(--primary)] to-[#1E3A8A] hover:from-[#1E40AF] hover:to-[#172554] text-white rounded-2xl font-black text-[17px] flex items-center justify-center gap-[var(--space-3)] transition-all shadow-xl shadow-blue-900/20 active:scale-[0.99] disabled:opacity-75 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="animate-spin" size={22} />
                      <span>جاري تسجيل الدخول...</span>
                    </>
                  ) : (
                    <>
                      <GoogleIcon />
                      <span>الدخول بحساب Google</span>
                    </>
                  )}
                </button>

                {formError && (
                  <p
                    role="alert"
                    className={`mt-[var(--space-4)] p-[var(--space-3)] rounded-xl flex items-center gap-[var(--space-2)] text-sm font-black border ${
                      isDark
                        ? 'bg-red-950/60 border-red-800 text-[var(--danger)]'
                        : 'bg-red-50 border-red-200 text-[var(--danger)]'
                    }`}
                  >
                    <AlertCircle size={17} className="shrink-0" />
                    <span>{formError}</span>
                  </p>
                )}

                {/* About Link */}
                <div className="mt-[var(--space-5)] pt-[var(--space-4)] border-t border-[var(--border)] flex items-center justify-center text-[16px] font-extrabold">
                  <button
                    type="button"
                    onClick={() => setShowAbout(true)}
                    className="whitespace-nowrap transition-colors cursor-pointer py-[var(--space-1)] text-slate-700 dark:text-slate-100 hover:text-[var(--primary)] dark:hover:text-[#60A5FA]"
                  >
                    حول تطبيق درة المنورة
                  </button>
                </div>

                <PWAInstallButton variant="login" />

                {/* High-Contrast Footer Credits (14px) */}
                <div className="mt-[var(--space-4)] pt-[var(--space-4)] border-t border-[var(--border)] flex justify-between items-center select-none">
                  <span className="text-[14px] font-black uppercase text-[var(--primary)]">
                    DMTC TRANSPORT
                  </span>
                  <span className="text-[14px] font-extrabold text-slate-700 dark:text-slate-100">
                    أحمد عبد الجليل
                  </span>
                </div>
              </div>
            </div>
          </motion.div>

          {/* Left Panel (RTL third column) - Hajj & Umrah Buses (visible >= 1280px only) */}
          <LoginSidePanel
            images={LEFT_PANEL_IMAGES}
            caption={'أسطول جاهز لموسم حج\u00A01448هـ'}
            isDark={isDark}
            enabled={isXlDesktop}
            className="hidden xl:block"
          />
        </div>
      )}
    </div>
  );
}
