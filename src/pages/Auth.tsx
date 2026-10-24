import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  loginWithEmail,
  registerWithEmail,
  loginWithGoogle,
  resetPassword,
  formatAuthError,
  checkAndSeedDatabase,
  getUserProfile,
  AuthErrorInfo
} from '../services/api';
import { Role } from '../types';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import {
  Sprout,
  Tractor,
  Users,
  Eye,
  EyeOff,
  AlertTriangle,
  ExternalLink,
  CheckCircle2,
  Lock,
  Mail,
  User,
  Building,
  KeyRound,
  Sparkles,
  ArrowRight
} from 'lucide-react';
import toast from 'react-hot-toast';

export const AuthPage = () => {
  const { user, profile, loading, signInDemo } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Mode: 'signin' or 'signup'
  const initialMode = searchParams.get('mode') === 'signup' ? 'signup' : 'signin';
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>(initialMode);

  // Common fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sign-up specific fields
  const [fullName, setFullName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [selectedRole, setSelectedRole] = useState<Role>('Customer');
  const [agreeTerms, setAgreeTerms] = useState(false);

  // Forgot password modal
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [isResetting, setIsResetting] = useState(false);

  // Operation not allowed / Setup diagnostics state
  const [authErrorBanner, setAuthErrorBanner] = useState<AuthErrorInfo | null>(null);

  // Synchronize URL query param when tab changes
  useEffect(() => {
    const mode = searchParams.get('mode');
    if (mode === 'signup' && authMode !== 'signup') {
      setAuthMode('signup');
    } else if (mode === 'signin' && authMode !== 'signin') {
      setAuthMode('signin');
    }
  }, [searchParams]);

  const switchMode = (mode: 'signin' | 'signup') => {
    setAuthMode(mode);
    setSearchParams({ mode });
    setAuthErrorBanner(null);
  };

  if (loading) return null;

  if (user) {
    if (!profile) {
      return <Navigate to="/role-selection" replace />;
    }
    return <Navigate to={profile.role === 'Customer' ? '/customer-dashboard' : '/marketplace'} replace />;
  }

  // Password validation helpers
  const isPasswordLongEnough = password.length >= 6;
  const doPasswordsMatch = password.length > 0 && password === confirmPassword;

  // Handle standard email/password login
  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error('Please enter both email and password.');
      return;
    }

    setIsSubmitting(true);
    setAuthErrorBanner(null);

    try {
      await loginWithEmail(email.trim(), password);
      toast.success('Welcome back to AgriBids!');
    } catch (err: any) {
      const formatted = formatAuthError(err);
      if (formatted.isOperationNotAllowed) {
        setAuthErrorBanner(formatted);
      } else {
        toast.error(formatted.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle distinct registration with role & profile metadata
  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      toast.error('Please fill in all required fields.');
      return;
    }

    if (!isPasswordLongEnough) {
      toast.error('Password must be at least 6 characters long.');
      return;
    }

    if (!doPasswordsMatch) {
      toast.error('Passwords do not match. Please re-check.');
      return;
    }

    if (!agreeTerms) {
      toast.error('Please accept the Terms of Service to create an account.');
      return;
    }

    setIsSubmitting(true);
    setAuthErrorBanner(null);

    try {
      await registerWithEmail(
        email.trim(),
        password,
        selectedRole,
        fullName.trim(),
        businessName.trim()
      );
      
      // Auto-seed sample open orders if first time
      await checkAndSeedDatabase();
      toast.success(`Account created as ${selectedRole}!`);
      navigate(selectedRole === 'Customer' ? '/customer-dashboard' : '/marketplace');
    } catch (err: any) {
      const formatted = formatAuthError(err);
      if (formatted.isOperationNotAllowed) {
        setAuthErrorBanner(formatted);
      } else {
        toast.error(formatted.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Google OAuth Sign-In (Works seamlessly without Email/Password requirement)
  const handleGoogleSignIn = async () => {
    setIsSubmitting(true);
    setAuthErrorBanner(null);

    try {
      const googleUser = await loginWithGoogle();
      const existingProfile = await getUserProfile(googleUser.uid);
      
      if (!existingProfile) {
        toast.success('Signed in with Google! Please choose your role.');
        navigate('/role-selection');
      } else {
        toast.success(`Welcome back, ${existingProfile.displayName || googleUser.displayName || 'User'}!`);
        navigate(existingProfile.role === 'Customer' ? '/customer-dashboard' : '/marketplace');
      }
    } catch (err: any) {
      const formatted = formatAuthError(err);
      if (formatted.code !== 'auth/popup-closed-by-user') {
        toast.error(formatted.message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Password Reset
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail) {
      toast.error('Please enter your email address.');
      return;
    }

    setIsResetting(true);
    try {
      await resetPassword(forgotEmail.trim());
      toast.success('Password reset email sent! Check your inbox.');
      setShowForgotModal(false);
      setForgotEmail('');
    } catch (err: any) {
      const formatted = formatAuthError(err);
      toast.error(formatted.message);
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-xl rounded-2xl bg-white p-6 sm:p-10 shadow-xl border border-neutral-100 transition-all">
        
        {/* Brand Header */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 shadow-sm ring-8 ring-emerald-50">
            <Sprout className="h-8 w-8" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-900 tracking-tight">
            {authMode === 'signin' ? 'Welcome Back to AgriBids' : 'Create Your AgriBids Account'}
          </h1>
          <p className="mt-2 text-sm text-neutral-500 max-w-md">
            {authMode === 'signin'
              ? 'Access your agricultural work orders, active bids, and real-time market updates.'
              : 'Join the premier Indian agricultural marketplace connecting farmland owners with verified contractors.'}
          </p>
        </div>

        {/* Tab Switcher: Sign In vs Sign Up */}
        <div className="mb-8 grid grid-cols-2 p-1.5 bg-neutral-100 rounded-xl">
          <button
            type="button"
            onClick={() => switchMode('signin')}
            className={`py-2.5 text-sm font-semibold rounded-lg transition-all ${
              authMode === 'signin'
                ? 'bg-white text-neutral-900 shadow-sm'
                : 'text-neutral-500 hover:text-neutral-800'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchMode('signup')}
            className={`py-2.5 text-sm font-semibold rounded-lg transition-all ${
              authMode === 'signup'
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-neutral-500 hover:text-neutral-800'
            }`}
          >
            Create Account
          </button>
        </div>

        {/* Actionable Error Alert if Email/Password is not enabled in Firebase Console */}
        {authErrorBanner && (
          <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-left animate-in fade-in duration-300">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-amber-600 mt-0.5 flex-shrink-0" />
              <div className="space-y-2 text-sm">
                <p className="font-semibold text-amber-900">{authErrorBanner.title}</p>
                <p className="text-amber-800 leading-relaxed text-xs sm:text-sm">
                  {authErrorBanner.message}
                </p>
                <div className="pt-2 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={handleGoogleSignIn}
                    className="gap-2 text-xs"
                  >
                    <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24">
                      <path d="M12.24 10.285V13.8h6.887c-.579 3.08-3.08 5.37-6.887 5.37-4.143 0-7.5-3.36-7.5-7.5s3.357-7.5 7.5-7.5c1.86 0 3.56.68 4.88 1.81l2.58-2.58C17.9 1.83 15.26 1 12.24 1 6.03 1 1 6.03 1 12.24S6.03 23.48 12.24 23.48c6.91 0 11.52-4.86 11.52-11.72 0-.79-.08-1.54-.23-2.26h-11.29z"/>
                    </svg>
                    Sign in with Google Instead
                  </Button>
                  {authErrorBanner.consoleUrl && (
                    <a
                      href={authErrorBanner.consoleUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-amber-400 bg-amber-100/80 text-amber-900 hover:bg-amber-200 transition-colors"
                    >
                      Enable in Firebase Console
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* SIGN IN FORM                                                              */}
        {/* ========================================================================= */}
        {authMode === 'signin' && (
          <form onSubmit={handleSignIn} className="space-y-4">
            <div>
              <Input
                label="Email Address"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@farmland.com"
                required
                autoComplete="email"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-sm font-medium text-neutral-700">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowForgotModal(true)}
                  className="text-xs font-medium text-emerald-600 hover:text-emerald-700 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  autoComplete="current-password"
                  className="flex h-10 w-full rounded-md border border-neutral-300 bg-white px-3 pr-10 py-2 text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-shadow"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-2.5 text-neutral-400 hover:text-neutral-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              className="w-full h-11 text-base font-semibold mt-2"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Authenticating...' : 'Sign In to Account'}
            </Button>

            {/* Social Authentication Divider */}
            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-neutral-200" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-white px-3 text-neutral-400 font-medium">Or continue with</span>
              </div>
            </div>

            {/* Google Login Button */}
            <Button
              type="button"
              variant="outline"
              className="w-full h-11 border-neutral-300 hover:bg-neutral-50 gap-3 font-semibold text-neutral-700"
              onClick={handleGoogleSignIn}
              disabled={isSubmitting}
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              Sign In with Google
            </Button>

            {/* Quick Demo Mode Jump Bar */}
            <div className="mt-8 pt-6 border-t border-neutral-100 bg-neutral-50/80 -mx-6 -mb-6 p-6 rounded-b-2xl">
              <div className="flex items-center gap-2 mb-3">
                <Sparkles className="h-4 w-4 text-emerald-600" />
                <span className="text-xs font-bold uppercase tracking-wider text-neutral-600">
                  Instant Test & Demo Access
                </span>
              </div>
              <p className="text-xs text-neutral-500 mb-3">
                Want to test the dashboards immediately without entering passwords?
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => signInDemo('Customer')}
                  className="bg-white hover:bg-emerald-50 hover:border-emerald-300 text-emerald-800 text-xs font-semibold py-2.5"
                >
                  <Tractor className="h-3.5 w-3.5 mr-1.5 text-emerald-600" />
                  Demo as Customer
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => signInDemo('Bidder')}
                  className="bg-white hover:bg-amber-50 hover:border-amber-300 text-amber-900 text-xs font-semibold py-2.5"
                >
                  <Users className="h-3.5 w-3.5 mr-1.5 text-amber-600" />
                  Demo as Bidder
                </Button>
              </div>
            </div>
          </form>
        )}

        {/* ========================================================================= */}
        {/* SIGN UP FORM (DISTINCT, COMPREHENSIVE ONBOARDING)                          */}
        {/* ========================================================================= */}
        {authMode === 'signup' && (
          <form onSubmit={handleSignUp} className="space-y-5">
            
            {/* Step 1: Explicit Role Selection Cards */}
            <div>
              <label className="block text-sm font-semibold text-neutral-900 mb-2">
                Select Your Account Role <span className="text-red-500">*</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div
                  onClick={() => setSelectedRole('Customer')}
                  className={`cursor-pointer rounded-xl p-3.5 border-2 transition-all flex flex-col justify-between ${
                    selectedRole === 'Customer'
                      ? 'border-emerald-600 bg-emerald-50/60 ring-2 ring-emerald-500/20'
                      : 'border-neutral-200 hover:border-emerald-300 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700">
                        <Tractor className="h-4 w-4" />
                      </div>
                      <span className="font-bold text-sm text-neutral-900">Customer</span>
                    </div>
                    {selectedRole === 'Customer' && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    )}
                  </div>
                  <p className="text-xs text-neutral-500 leading-snug">
                    Post crop work orders (harvesting, spraying, tilling) & accept bids.
                  </p>
                </div>

                <div
                  onClick={() => setSelectedRole('Bidder')}
                  className={`cursor-pointer rounded-xl p-3.5 border-2 transition-all flex flex-col justify-between ${
                    selectedRole === 'Bidder'
                      ? 'border-emerald-600 bg-emerald-50/60 ring-2 ring-emerald-500/20'
                      : 'border-neutral-200 hover:border-emerald-300 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-lg bg-amber-100 text-amber-700">
                        <Users className="h-4 w-4" />
                      </div>
                      <span className="font-bold text-sm text-neutral-900">Bidder</span>
                    </div>
                    {selectedRole === 'Bidder' && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    )}
                  </div>
                  <p className="text-xs text-neutral-500 leading-snug">
                    Browse open farm work orders & submit competitive price bids (₹).
                  </p>
                </div>
              </div>
            </div>

            {/* Profile Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Full Name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Rajesh Kumar"
                autoComplete="name"
              />
              <Input
                label={selectedRole === 'Customer' ? 'Farm / Village Name' : 'Company / Machinery Fleet'}
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder={selectedRole === 'Customer' ? 'Green Meadows Farm' : 'Kisan Agri Machinery'}
              />
            </div>

            {/* Email Address */}
            <Input
              label="Email Address"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="farmer@agribids.in"
              required
              autoComplete="email"
            />

            {/* Password Field with criteria */}
            <div>
              <label className="block text-sm font-medium text-neutral-700 mb-1">
                Password (min 6 characters)
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  required
                  autoComplete="new-password"
                  className="flex h-10 w-full rounded-md border border-neutral-300 bg-white px-3 pr-10 py-2 text-sm placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-shadow"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-2.5 text-neutral-400 hover:text-neutral-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {/* Password strength helper */}
              {password.length > 0 && (
                <div className="mt-1.5 flex items-center gap-1.5 text-xs">
                  <div
                    className={`h-1.5 flex-1 rounded-full transition-all ${
                      password.length >= 8
                        ? 'bg-emerald-500'
                        : password.length >= 6
                        ? 'bg-amber-400'
                        : 'bg-red-400'
                    }`}
                  />
                  <span className="text-neutral-500">
                    {password.length >= 8 ? 'Strong' : password.length >= 6 ? 'Good' : 'Too short (min 6)'}
                  </span>
                </div>
              )}
            </div>

            {/* Confirm Password Field */}
            <div>
              <label className="block text-sm font-medium text-neutral-700 mb-1">
                Confirm Password
              </label>
              <div className="relative">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat your password"
                  required
                  autoComplete="new-password"
                  className={`flex h-10 w-full rounded-md border px-3 pr-10 py-2 text-sm transition-shadow ${
                    confirmPassword.length > 0
                      ? doPasswordsMatch
                        ? 'border-emerald-500 focus:ring-2 focus:ring-emerald-500'
                        : 'border-red-400 focus:ring-2 focus:ring-red-500'
                      : 'border-neutral-300 focus:ring-2 focus:ring-emerald-500'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-2.5 text-neutral-400 hover:text-neutral-600"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {confirmPassword.length > 0 && (
                <p className={`mt-1 text-xs font-medium ${doPasswordsMatch ? 'text-emerald-600' : 'text-red-500'}`}>
                  {doPasswordsMatch ? '✓ Passwords match' : '✗ Passwords do not match'}
                </p>
              )}
            </div>

            {/* Terms Checkbox */}
            <div className="flex items-start gap-2.5 pt-1">
              <input
                id="agree-terms"
                type="checkbox"
                checked={agreeTerms}
                onChange={(e) => setAgreeTerms(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-neutral-300 text-emerald-600 focus:ring-emerald-500"
              />
              <label htmlFor="agree-terms" className="text-xs text-neutral-600 leading-snug cursor-pointer">
                I agree to the <span className="font-semibold text-neutral-800">AgriBids Marketplace Terms</span>, commodity bidding guidelines, and local agricultural fair trade standards.
              </label>
            </div>

            {/* Create Account Button */}
            <Button
              type="submit"
              className="w-full h-11 text-base font-semibold mt-2"
              disabled={isSubmitting || !isPasswordLongEnough || !doPasswordsMatch || !agreeTerms}
            >
              {isSubmitting ? 'Creating Account...' : `Register as ${selectedRole}`}
            </Button>

            {/* Alternative Sign up with Google */}
            <div className="relative my-4">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-neutral-200" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-white px-3 text-neutral-400 font-medium">Or register with</span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full h-11 border-neutral-300 hover:bg-neutral-50 gap-3 font-semibold text-neutral-700"
              onClick={handleGoogleSignIn}
              disabled={isSubmitting}
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              Sign Up with Google
            </Button>
          </form>
        )}

        {/* Footer info switch */}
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

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-neutral-100">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-emerald-100 text-emerald-700">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-neutral-900">Reset Your Password</h3>
                <p className="text-xs text-neutral-500">We'll send you a secure link to reset it.</p>
              </div>
            </div>

            <form onSubmit={handleResetPassword} className="space-y-4">
              <Input
                label="Registered Email Address"
                type="email"
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                placeholder="your.email@example.com"
                required
              />

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowForgotModal(false)}
                  disabled={isResetting}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={isResetting || !forgotEmail}
                >
                  {isResetting ? 'Sending Link...' : 'Send Reset Link'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
