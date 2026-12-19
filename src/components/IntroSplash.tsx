import { t } from '../lib/i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const SEEN = 'stockloop-intro-seen';
/** How long the intro runs before it fades into the site (keep in step with the CSS). */
const LENGTH_MS = 2600;

/** While the intro plays, the page behind it holds its animations (see HeroArt). */
function markIntro(on: boolean) {
  if (on) document.documentElement.dataset.intro = 'on';
  else {
    delete document.documentElement.dataset.intro;
    window.dispatchEvent(new Event('stockloop:intro-done'));
  }
}

function shouldShow() {
  try {
    if (sessionStorage.getItem(SEEN)) return false;
  } catch {
    /* storage blocked: show once per page load */
  }
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  if (navigator.webdriver) return false; // automated checks
  return true;
}

/**
 * The StockLoop logo intro (about 2.6 s), once per visit. It is drawn in code, not
 * a video: sharp on every screen, nothing to download, so it starts at once. Tap
 * Skip, press Esc, or wait; it fades into the site.
 */
export function IntroSplash({ onDone }: { onDone?: () => void }) {
  const [show, setShow] = useState(shouldShow);
  const [leaving, setLeaving] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const word = useRef<HTMLSpanElement>(null);

  // Nothing to play: the site is ready at once.
  useEffect(() => {
    if (!show) {
      markIntro(false);
      onDone?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  // The mark starts in the middle of the screen, then slides aside for the name:
  // measure the name so the slide is exact in every language and font size.
  useLayoutEffect(() => {
    if (!show || !word.current || !root.current) return;
    const gap = parseFloat(getComputedStyle(word.current.parentElement!).columnGap) || 0;
    root.current.style.setProperty('--intro-shift', `${(word.current.offsetWidth + gap) / 2}px`);
  }, [show]);

  useEffect(() => {
    if (!show) return;
    try {
      sessionStorage.setItem(SEEN, '1');
    } catch {
      /* ignore */
    }
    markIntro(true);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', onKey);
    const timer = window.setTimeout(finish, LENGTH_MS);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  function finish() {
    setLeaving(true);
    markIntro(false);
    window.setTimeout(() => {
      setShow(false);
      document.body.style.overflow = '';
    }, 450);
  }

  if (!show) return null;
  return (
    <div ref={root} className={`intro${leaving ? ' intro-leaving' : ''}`} role="dialog" aria-label={t('StockLoop intro')}>
      <div className="intro-light" aria-hidden="true" />
      <div className="intro-lockup" aria-hidden="true">
        <svg className="intro-mark" viewBox="0 0 64 64" width="88" height="88">
          <defs>
            <linearGradient id="intro-bg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#2f8f5f" />
              <stop offset="1" stopColor="#145234" />
            </linearGradient>
          </defs>
          <rect width="64" height="64" rx="16" fill="url(#intro-bg)" />
          <path className="intro-loop" pathLength="1" d="M50 30a18 18 0 1 1-5.3-12.7" fill="none" stroke="#ffd36b" strokeWidth="5" strokeLinecap="round" />
          <path className="intro-tip" d="M46.5 9.5 47 19.6l-10 .6" fill="none" stroke="#ffd36b" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
          <g className="intro-crate">
            <path d="M22 27l10-5 10 5v11l-10 5-10-5z" fill="#fff" />
            <path d="M22 27l10 5 10-5M32 32v11" fill="none" stroke="#1f6f4a" strokeWidth="2.2" strokeLinejoin="round" />
          </g>
        </svg>
        <span ref={word} className="intro-word">
          <span className="intro-name">StockLoop</span>
          <span className="intro-tag">{t('Spare stock, shared nearby')}</span>
        </span>
      </div>
      <button type="button" className="intro-skip" onClick={finish}>
        {t('Skip')}
      </button>
    </div>
  );
}
