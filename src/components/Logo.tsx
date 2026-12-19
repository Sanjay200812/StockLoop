import { t } from '../lib/i18n';
/** StockLoop mark: a crate inside a looping arrow (stock going round between nearby shops). */
export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="sl-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2f8f5f" />
          <stop offset="1" stopColor="#145234" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#sl-bg)" />
      <path d="M50 30a18 18 0 1 1-5.3-12.7" fill="none" stroke="#ffd36b" strokeWidth="5" strokeLinecap="round" />
      <path d="M46.5 9.5 47 19.6l-10 .6" fill="none" stroke="#ffd36b" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 27l10-5 10 5v11l-10 5-10-5z" fill="#fff" />
      <path d="M22 27l10 5 10-5M32 32v11" fill="none" stroke="#1f6f4a" strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ tagline = true }: { tagline?: boolean }) {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo-text">
        <span className="brand-name">StockLoop</span>
        {tagline && <span className="brand-tag">{t('Spare stock, shared nearby')}</span>}
      </span>
    </span>
  );
}
