import { t } from '../lib/i18n';
import { useState } from 'react';
import { signInWithPhoneCode } from '../lib/firebase';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { accountStatus } from '../lib/api';
import { formatMobile, friendlyAuthError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { EMAIL_RE, MIN_PASSWORD } from '../components/AccountForm';
import { ErrorNote, Field, SuccessNote } from '../components/ui';
import { PasswordInput } from '../components/PasswordInput';

type Way = 'old' | 'email' | 'mobile';

/**
 * Reset or change your password, three ways:
 *   Old password → type the current password and a new one.
 *   Email        → get a link to choose a new password.
 *   Mobile       → enter the 6-digit code, then choose a new password.
 */
export default function ForgotPassword() {
  const { session } = useSession();
  const navigate = useNavigate();
  const fromSignIn = (useLocation().state ?? {}) as { email?: string };
  const [way, setWay] = useState<Way>('old');
  const [email, setEmail] = useState(fromSignIn.email || session?.user.email || '');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [mobile, setMobile] = useState('');
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  function pick(w: Way) {
    setWay(w);
    setError(null);
    setInfo(null);
  }

  async function run(fn: () => Promise<void>) {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  const withOldPassword = (e: React.FormEvent) => {
    e.preventDefault();
    const addr = email.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) return setError('Enter a valid email address.');
    if (!oldPassword) return setError('Enter your old password.');
    if (newPassword.length < MIN_PASSWORD) return setError(t('Choose a new password of at least {n} characters.', { n: MIN_PASSWORD }));
    if (newPassword !== confirm) return setError('The two new passwords do not match.');
    if (newPassword === oldPassword) return setError('The new password must be different from the old one.');
    void run(async () => {
      // Checking the old password signs you in; then the new one is saved.
      const { error } = await db().auth.signInWithPassword({ email: addr, password: oldPassword });
      if (error) {
        if (/Invalid login credentials/i.test(error.message)) throw new Error('The old password is wrong. Try the email or mobile option instead.');
        throw error;
      }
      const { error: e2 } = await db().auth.updateUser({ password: newPassword });
      if (e2) throw e2;
      navigate('/', { replace: true });
    });
  };

  const withEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const addr = email.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) return setError('Enter a valid email address.');
    void run(async () => {
      const { error } = await db().auth.resetPasswordForEmail(addr, { redirectTo: `${window.location.origin}/reset-password` });
      if (error) throw error;
      setInfo(t('If an account uses {email}, we sent it a link to choose a new password.', { email: addr }));
    });
  };

  const sendCode = (e?: React.FormEvent) => {
    e?.preventDefault();
    const phone = normalizeMobile(mobile);
    if (!phone) return setError('Enter a 10-digit mobile number, like 98480 12345.');
    void run(async () => {
      const status = await accountStatus({ phone });
      if (status === 'none') throw new Error('No account uses this mobile number.');
      setCodeSentTo(phone);
      setCode('');
      setInfo(t('Code sent to {phone}. Enter the 6-digit code below.', { phone: formatMobile(phone) }));
    });
  };

  const verifyCode = (e: React.FormEvent) => {
    e.preventDefault();
    const token = code.replace(/\s/g, '');
    if (!codeSentTo) return;
    if (!/^\d{6}$/.test(token)) return setError('Enter the 6-digit code.');
    void run(async () => {
      const result = await signInWithPhoneCode(codeSentTo, token);
      if (result.status !== 'ok') throw new Error('No account uses this mobile number.');
      // Signed in with the code: now choose the new password.
      navigate('/reset-password', { replace: true });
    });
  };

  return (
    <section className="narrow" aria-labelledby="forgot-title">
      <h1 id="forgot-title">{t('Reset your password')}</h1>
      <div className="card auth-card">
        <div className="method-switch method-switch-3" role="tablist" aria-label={t('How to reset your password')}>
          {(
            [
              ['old', 'Old password'],
              ['email', 'Email link'],
              ['mobile', 'Mobile code'],
            ] as const
          ).map(([w, label]) => (
            <button key={w} type="button" role="tab" aria-selected={way === w} className={way === w ? 'on' : ''} onClick={() => pick(w)}>
              {label}
            </button>
          ))}
        </div>
        <ErrorNote>{error}</ErrorNote>
        <SuccessNote>{info}</SuccessNote>

        {way === 'old' && (
          <form className="auth-form" onSubmit={withOldPassword} noValidate>
            <p className="muted small">{t('Remember your old password? Change it here.')}</p>
            <Field label={t('Email')} htmlFor="fp-email">
              <input id="fp-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label={t('Old password')} htmlFor="fp-old">
              <PasswordInput id="fp-old" autoComplete="current-password" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} />
            </Field>
            <Field label={t('New password')} htmlFor="fp-new" hint={`At least ${MIN_PASSWORD} characters.`}>
              <PasswordInput id="fp-new" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </Field>
            <Field label={t('Type the new password again')} htmlFor="fp-confirm">
              <PasswordInput id="fp-confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </Field>
            <div className="actions">
              <span />
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? t('Saving…') : t('Change password')}
              </button>
            </div>
          </form>
        )}

        {way === 'email' && (
          <form className="auth-form" onSubmit={withEmail} noValidate>
            <p className="muted small">{t('We\'ll email you a link to choose a new password.')}</p>
            <Field label={t('Email')} htmlFor="fp-email">
              <input id="fp-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <div className="actions">
              <span />
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? t('Sending…') : t('Send link')}
              </button>
            </div>
          </form>
        )}

        {way === 'mobile' &&
          (!codeSentTo ? (
            <form className="auth-form" onSubmit={sendCode} noValidate>
              <p className="muted small">{t('Enter the mobile number on your account, then your 6-digit code.')}</p>
              <Field label={t('Mobile number')} htmlFor="fp-mobile">
                <input id="fp-mobile" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98480 12345" value={mobile} onChange={(e) => setMobile(e.target.value)} />
              </Field>
              <div className="actions">
                <span />
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy ? t('Checking…') : t('Send code')}
                </button>
              </div>
            </form>
          ) : (
            <form className="auth-form" onSubmit={verifyCode} noValidate>
              <Field label={t('6-digit code sent to {phone}', { phone: formatMobile(codeSentTo) })} htmlFor="fp-code" hint={<span className="demo-code">{t('For demo, use code')} <strong>123456</strong></span>}>
                <input id="fp-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              </Field>
              <div className="actions">
                <button type="button" className="link" onClick={() => { setCodeSentTo(null); setInfo(null); setError(null); }} disabled={busy}>
                  {t('Change number')}</button>

                <button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6}>
                  {busy ? t('Please wait…') : t('Verify code')}
                </button>
              </div>
            </form>
          ))}
      </div>
      <p>
        <Link to="/signin">{t('Back to Sign in')}</Link>
      </p>
    </section>
  );
}
