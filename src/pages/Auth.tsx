import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Eye, EyeOff, FileText, Sparkles, Sprout, Tractor, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { homePathFor, useAuth } from '../context/AuthContext';
import { ApiError, authApi, errorMessage, legalApi } from '../services/api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { policyKeyForRole } from '@/shared/legal';
import type { DemoAccount, LegalPolicy, PolicyKey, PublicUser, UserRole } from '@/shared/types';

const ROLE_LABEL: Record<UserRole, string> = { producer: 'Producer', bidder: 'Bidder' };
const MIN_PASSWORD = 8;

const passwordInputClass =
  'flex h-10 w-full rounded-md border border-neutral-300 bg-white px-3 pr-10 py-2 text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-shadow';

export const AuthPage = () => {
  const { user, loading, login, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const authMode: 'signin' | 'signup' = searchParams.get('mode') === 'signup' ? 'signup' : 'signin';
  const switchMode = (mode: 'signin' | 'signup') => setSearchParams({ mode });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sign-up only
  const [role, setRole] = useState<UserRole>('producer');
  const [displayName, setDisplayName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [phone, setPhone] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [policies, setPolicies] = useState<Partial<Record<PolicyKey, LegalPolicy>>>({});
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [showTerms, setShowTerms] = useState(false);

  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  const policyKey = policyKeyForRole(role);
  const policy = policies[policyKey];

  // Demo quick-login only exists when the server runs with DEMO_MODE=true (404 otherwise).
  useEffect(() => {
    authApi
      .demoAccounts()
      .then((r) => setDemoAccounts(r.accounts))
      .catch(() => setDemoAccounts([]));
  }, []);

  // Load the Terms for the selected role: the version shown is the version accepted.
  useEffect(() => {
    if (authMode !== 'signup' || policies[policyKey]) return;
    let cancelled = false;
    setPolicyError(null);
    legalApi
      .get(policyKey)
      .then((p) => !cancelled && setPolicies((prev) => ({ ...prev, [policyKey]: p })))
      .catch((err) => !cancelled && setPolicyError(errorMessage(err, 'Could not load the Terms & Conditions.')));
    return () => {
      cancelled = true;
    };
  }, [authMode, policyKey, policies]);

  if (loading) return null;
  if (user) return <Navigate to={homePathFor(user)} replace />;

  const selectRole = (next: UserRole) => {
    if (next === role) return;
    setRole(next);
    setAgreeTerms(false); // different Terms: must be accepted again
  };

  const doPasswordsMatch = password.length > 0 && password === confirmPassword;
  const canSignUp =
    !isSubmitting && password.length >= MIN_PASSWORD && doPasswordsMatch && agreeTerms && !!policy && displayName.trim().length > 0;

  const welcome = (u: PublicUser, verb: string) => {
    toast.success(`${verb}, ${u.displayName}!`);
    navigate(homePathFor(u), { replace: true });
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      welcome(await login({ email: email.trim(), password }), 'Welcome back');
    } catch (err) {
      toast.error(errorMessage(err, 'Sign-in failed.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDemoLogin = async (account: DemoAccount) => {
    setIsSubmitting(true);
    try {
      welcome(await login({ email: account.email, password: account.password }), 'Welcome');
    } catch (err) {
      toast.error(errorMessage(err, 'Demo sign-in failed. Has `npm run seed` been run?'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policy) return;
    setIsSubmitting(true);
    try {
      const u = await register({
        email: email.trim(),
        password,
        role,
        displayName: displayName.trim(),
        orgName: orgName.trim() || undefined,
        phone: phone.trim() || undefined,
        termsVersion: policy.version,
        acceptTerms: true,
      });
      welcome(u, `Account created as ${ROLE_LABEL[u.role]}. Welcome`);
    } catch (err) {
      toast.error(errorMessage(err, 'Registration failed.'));
      // Terms changed on the server while this page was open: reload them and ask again.
      if (err instanceof ApiError && err.code === 'TERMS_VERSION_MISMATCH') {
        setPolicies({});
        setAgreeTerms(false);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const PasswordToggle = () => (
    <button
      type="button"
      onClick={() => setShowPassword((v) => !v)}
      className="absolute right-3 top-2.5 text-neutral-400 hover:text-neutral-600"
      aria-label={showPassword ? 'Hide password' : 'Show password'}
    >
      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
    </button>
  );

  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-xl rounded-2xl bg-white p-6 sm:p-10 shadow-xl border border-neutral-100">
        {/* Brand header */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 shadow-sm ring-8 ring-emerald-50">
            <Sprout className="h-8 w-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-900 tracking-tight">
            {authMode === 'signin' ? 'Welcome Back to AgriBids' : 'Create Your AgriBids Account'}
          </h1>
          <p className="mt-2 text-sm text-neutral-500 max-w-md">
            {authMode === 'signin'
              ? 'Sign in to manage harvesting work orders, bids and contracts.'
              : 'Connecting farmland Producers with harvesting contractors through sealed bids.'}
          </p>
        </div>

        {/* Mode switcher */}
        <div className="mb-8 grid grid-cols-2 p-1.5 bg-neutral-100 rounded-xl">
          {(['signin', 'signup'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => switchMode(mode)}
              className={`py-2.5 text-sm font-semibold rounded-lg transition-all ${
                authMode === mode ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
              }`}
            >
              {mode === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          ))}
        </div>

        {/* ---------------- SIGN IN ---------------- */}
        {authMode === 'signin' && (
          <form onSubmit={handleSignIn} className="space-y-4">
            <Input
              label="Email Address"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@farmland.in"
              required
              autoComplete="email"
            />
            <div>
              <label className="block text-sm font-medium text-neutral-700 mb-1">Password</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  autoComplete="current-password"
                  className={passwordInputClass}
                />
                <PasswordToggle />
              </div>
              <p className="mt-1.5 text-xs text-neutral-500">
                Forgot your password? Ask the AgriBids administrator to reset it for you.
              </p>
            </div>

            <Button type="submit" className="w-full h-11 text-base font-semibold mt-2" disabled={isSubmitting}>
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </Button>

            {demoAccounts.length > 0 && (
              <div className="mt-8 pt-6 border-t border-neutral-100 bg-neutral-50/80 -mx-6 -mb-6 sm:-mx-10 sm:-mb-10 p-6 sm:px-10 rounded-b-2xl">
                <div className="flex items-center gap-2 mb-1">
                  <Sparkles className="h-4 w-4 text-emerald-600" />
                  <span className="text-xs font-bold uppercase tracking-wider text-neutral-600">Demo accounts</span>
                </div>
                <p className="text-xs text-neutral-500 mb-3">
                  Demo mode is on. Sign in instantly as a seeded user.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {demoAccounts.map((a) => (
                    <Button
                      key={a.email}
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isSubmitting}
                      onClick={() => handleDemoLogin(a)}
                      className={`h-auto justify-start gap-2 bg-white py-2 text-left ${
                        a.role === 'producer' ? 'hover:border-emerald-300 hover:bg-emerald-50' : 'hover:border-amber-300 hover:bg-amber-50'
                      }`}
                    >
                      {a.role === 'producer' ? (
                        <Tractor className="h-4 w-4 shrink-0 text-emerald-600" />
                      ) : (
                        <Users className="h-4 w-4 shrink-0 text-amber-600" />
                      )}
                      <span className="flex flex-col">
                        <span className="font-semibold">{a.displayName}</span>
                        <span className="text-[11px] text-neutral-500">{ROLE_LABEL[a.role]}</span>
                      </span>
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}

        {/* ---------------- SIGN UP ---------------- */}
        {authMode === 'signup' && (
          <form onSubmit={handleSignUp} className="space-y-5">
            <div>
              <label className="block text-sm font-semibold text-neutral-900 mb-2">
                Account role <span className="text-red-500">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    ['producer', Tractor, 'bg-emerald-100 text-emerald-700', 'Farmland owner. Post harvesting work orders and accept the best bid.'],
                    ['bidder', Users, 'bg-amber-100 text-amber-700', 'Harvesting service provider. Bid on jobs; win one and you become its Contractor.'],
                  ] as const
                ).map(([value, Icon, iconClass, text]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => selectRole(value)}
                    aria-pressed={role === value}
                    className={`text-left rounded-xl p-3.5 border-2 transition-all ${
                      role === value
                        ? 'border-emerald-600 bg-emerald-50/60 ring-2 ring-emerald-500/20'
                        : 'border-neutral-200 hover:border-emerald-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2">
                        <div className={`p-1.5 rounded-lg ${iconClass}`}>
                          <Icon className="h-4 w-4" />
                        </div>
                        <span className="font-bold text-sm text-neutral-900">{ROLE_LABEL[value]}</span>
                      </div>
                      {role === value && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                    </div>
                    <p className="text-xs text-neutral-500 leading-snug">{text}</p>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-neutral-400">The role is fixed once the account is created.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Full Name *"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Rajesh Kumar"
                required
                maxLength={80}
                autoComplete="name"
              />
              <Input
                label={role === 'producer' ? 'Farm / Village Name' : 'Company / Machinery Fleet'}
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder={role === 'producer' ? 'Green Meadows Farm' : 'Kisan Agri Machinery'}
                maxLength={120}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Email Address *"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="farmer@agribids.in"
                required
                autoComplete="email"
              />
              <Input
                label="Phone (optional)"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98xxx xxxxx"
                maxLength={20}
                autoComplete="tel"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-neutral-700 mb-1">Password *</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={`At least ${MIN_PASSWORD} characters`}
                    required
                    minLength={MIN_PASSWORD}
                    maxLength={72}
                    autoComplete="new-password"
                    className={passwordInputClass}
                  />
                  <PasswordToggle />
                </div>
                {password.length > 0 && password.length < MIN_PASSWORD && (
                  <p className="mt-1 text-xs text-red-500">Too short (min {MIN_PASSWORD}).</p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-neutral-700 mb-1">Confirm Password *</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat password"
                  required
                  autoComplete="new-password"
                  className={passwordInputClass}
                />
                {confirmPassword.length > 0 && (
                  <p className={`mt-1 text-xs font-medium ${doPasswordsMatch ? 'text-emerald-600' : 'text-red-500'}`}>
                    {doPasswordsMatch ? '✓ Passwords match' : '✗ Passwords do not match'}
                  </p>
                )}
              </div>
            </div>

            {/* Terms & Conditions: required, versioned, recorded server-side */}
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
              {policyError ? (
                <p className="text-sm text-red-600">{policyError}</p>
              ) : !policy ? (
                <p className="text-sm text-neutral-500">Loading Terms & Conditions…</p>
              ) : (
                <div className="flex items-start gap-2.5">
                  <input
                    id="agree-terms"
                    type="checkbox"
                    checked={agreeTerms}
                    onChange={(e) => setAgreeTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-neutral-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <label htmlFor="agree-terms" className="text-sm text-neutral-700 leading-snug">
                    I have read and agree to the{' '}
                    <button
                      type="button"
                      onClick={() => setShowTerms(true)}
                      className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800"
                    >
                      {policy.title} ({policy.version})
                    </button>
                    . I understand AgriBids is only a facilitator, payment is settled directly between the parties, and
                    crop, weather and equipment risks are not borne by the platform.
                  </label>
                </div>
              )}
            </div>

            <Button type="submit" className="w-full h-11 text-base font-semibold" disabled={!canSignUp}>
              {isSubmitting ? 'Creating Account...' : `Register as ${ROLE_LABEL[role]}`}
            </Button>
          </form>
        )}

        <div className="mt-8 text-center text-sm">
          <span className="text-neutral-500">
            {authMode === 'signin' ? "Don't have an account yet? " : 'Already registered? '}
          </span>
          <button
            type="button"
            onClick={() => switchMode(authMode === 'signin' ? 'signup' : 'signin')}
            className="font-bold text-emerald-600 hover:text-emerald-700 hover:underline"
          >
            {authMode === 'signin' ? 'Create an account' : 'Sign in here'}
          </button>
        </div>
      </div>

      {policy && (
        <Modal
          isOpen={showTerms}
          onClose={() => setShowTerms(false)}
          title={`${policy.title} · ${policy.version}`}
          size="lg"
          footer={
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setShowTerms(false)}>
                Close
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setAgreeTerms(true);
                  setShowTerms(false);
                }}
              >
                I agree
              </Button>
            </div>
          }
        >
          <PolicyText policy={policy} />
        </Modal>
      )}
    </div>
  );
};

const PolicyText = ({ policy }: { policy: LegalPolicy }) => (
  <div className="space-y-5 text-sm text-neutral-700">
    <p className="text-xs text-neutral-500">Effective {policy.effectiveDate}</p>
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
      <p className="mb-2 flex items-center gap-2 font-semibold text-emerald-900">
        <FileText className="h-4 w-4" /> Key points
      </p>
      <ul className="list-disc space-y-1 pl-5 text-emerald-900">
        {policy.summary.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </div>
    {policy.sections.map((section) => (
      <section key={section.heading}>
        <h3 className="mb-1.5 font-semibold text-neutral-900">{section.heading}</h3>
        <div className="space-y-2 leading-relaxed">
          {section.body.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </section>
    ))}
  </div>
);
