import { t } from '../lib/i18n';
import { useState } from 'react';
import { signInWithPhoneCode } from '../lib/firebase';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { db } from '../lib/supabase';
import { getMyProfile } from '../lib/api';
import { formatMobile, friendlyAuthError, normalizeMobile } from '../lib/format';
import { useSession } from '../lib/session';
import { useAsync } from '../lib/useAsync';
import { ErrorNote, Loading, SuccessNote, Field } from '../components/ui';

/**
 * After creating an account with email or Google: confirm the mobile number by
 * its 6-digit code, which adds it to the login so "Mobile number" sign-in works for it.
 * Optional: "Skip for now" keeps email / Google sign-in only.
 */
export default function VerifyMobile() {
  const { loading, session } = useSession();
  const navigate = useNavigate();
  const profile = useAsync(getMyProfile, [session?.user.id]);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (loading || profile.loading) return <Loading />;
  if (!session) return <Navigate to="/signin" replace />;

  const verified = session.user.phone ? normalizeMobile(session.user.phone) : null;
  const phone = profile.data?.phone ?? null;

  if (verified)
    return (
      <section className="narrow" aria-labelledby="verify-title">
        <h1 id="verify-title">{t('Mobile number verified')}</h1>
        <div className="card auth-card">
          <SuccessNote>{t('You can sign in with')}{' '}{formatMobile(verified)}{' '}{t('and your 6-digit code.')}</SuccessNote>
          <p>
            <Link className="btn btn-primary" to="/">{t('Go to Find Stock')}</Link>
          </p>
        </div>
      </section>
    );

  if (!phone)
    return (
      <section className="narrow">
        <h1>{t('Verify your mobile number')}</h1>
        <p>{t('Finish creating your account first.')}</p>
        <Link className="btn btn-primary" to="/setup">{t('Create account')}</Link>
      </section>
    );

  function sendCode() {
    setError(null);
    setSent(true);
    setCode('');
    setInfo(t('Code sent to {phone}. Enter the 6-digit code below.', { phone: formatMobile(phone!) }));
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    const token = code.replace(/\s/g, '');
    if (!/^\d{6}$/.test(token)) return setError('Enter the 6-digit code.');
    setError(null);
    setBusy(true);
    try {
      await signInWithPhoneCode(phone!, token, 'link-phone');
      await db().auth.refreshSession();
      navigate('/', { replace: true });
    } catch (err) {
      setInfo(null);
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="narrow" aria-labelledby="verify-title">
      <h1 id="verify-title">{t('Verify your mobile number')}</h1>
      <div className="card auth-card">
        <p>
          {t('Your account is ready. Confirm')}{' '}<strong>{formatMobile(phone)}</strong>{' '}{t('with your 6-digit code so you can also sign in with your mobile number.')}</p>
        <ErrorNote>{error}</ErrorNote>
        <SuccessNote>{info}</SuccessNote>
        {!sent ? (
          <div className="actions">
            <button type="button" className="btn btn-primary" onClick={sendCode} disabled={busy}>
              {t('Send code')}</button>
            <Link className="btn btn-ghost" to="/">{t('Skip for now')}</Link>
          </div>
        ) : (
          <form className="auth-form" onSubmit={verify} noValidate>
            <Field label={t('6-digit code sent to {phone}', { phone: formatMobile(phone) })} htmlFor="verify-code" hint={<span className="demo-code">{t('For demo, use code')} <strong>123456</strong></span>}>
              <input id="verify-code" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <div className="actions">

              <Link to="/">{t('Skip for now')}</Link>
              <button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6}>
                {busy ? t('Please wait…') : t('Verify')}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
