import React, { useState } from 'react';
import { signIn, signUp, signInWithGoogle, verifyOtp } from '../lib/supabase';
import { LogIn, UserPlus, Mail, Lock, ShieldCheck, Brain } from 'lucide-react';
import ThemeToggle from './ThemeToggle';
import toast from 'react-hot-toast';

const Auth: React.FC = () => {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      if (isLogin) {
        const { error } = await signIn(email, password);
        if (error) throw error;
        toast.success('Successfully signed in!');
      } else {
        const { error } = await signUp(email, password);
        if (error) throw error;
        toast.success('Confirmation code sent! Please check your email.');
        setIsVerifying(true);
      }
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Authentication failed';
      toast.error(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const { error } = await verifyOtp(email, otp);
      if (error) throw error;
      toast.success('Email verified successfully! You are now signed in.');
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Verification failed';
      toast.error(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    try {
      const { error } = await signInWithGoogle();
      if (error) throw error;
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Google login failed';
      toast.error(errorMessage);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface transition-colors duration-state-change">
      <div className="w-full max-w-6xl mx-auto px-gutter-md sm:px-gutter-lg py-gutter-md flex items-center justify-between">
        <div className="flex items-center gap-gutter-sm">
          <div className="w-8 h-8 rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center shrink-0">
            <Brain className="w-4 h-4" aria-hidden="true" />
          </div>
          <span className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
            Memorai
          </span>
        </div>
        <ThemeToggle />
      </div>

      <main className="flex-1 flex items-center justify-center p-gutter-md">
        <div className="w-full max-w-md rounded-lg bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-gutter-lg sm:p-gutter-xl">
          <div className="text-center mb-gutter-lg">
            <div className="w-12 h-12 mx-auto mb-gutter-md rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center overflow-hidden p-2">
              <img
                src="/logo.png"
                alt="Memorai Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface mb-1">
              {isVerifying ? 'Verify your email' : isLogin ? 'Sign in to Memorai' : 'Create your archive'}
            </h1>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              A personal archive for curated web content
            </p>
          </div>

          {!isVerifying && (
            <div className="mb-gutter-lg">
              <button
                type="button"
                onClick={handleGoogleLogin}
                className="w-full min-h-[44px] py-gutter-sm px-gutter-md rounded-md bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-lg hover:border-light-outline dark:hover:border-dark-outline transition-colors duration-state-change ease-state-change flex items-center justify-center gap-gutter-sm"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    fill="#4285F4"
                  />
                  <path
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    fill="#34A853"
                  />
                  <path
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    fill="#FBBC05"
                  />
                  <path
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    fill="#EA4335"
                  />
                </svg>
                Continue with Google
              </button>

              <div className="relative flex items-center justify-center mt-gutter-lg">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-light-outline-variant dark:border-dark-outline-variant" />
                </div>
                <span className="relative px-gutter-md bg-light-surface-container dark:bg-dark-surface-container font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Or continue with email
                </span>
              </div>
            </div>
          )}

          {isVerifying ? (
            <form onSubmit={handleVerify} className="space-y-gutter-md">
              <div>
                <label htmlFor="otp" className="block font-label text-label-md text-light-on-surface dark:text-dark-on-surface mb-1.5">
                  Verification Code
                </label>
                <div className="relative">
                  <ShieldCheck className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                  <input
                    id="otp"
                    type="text"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    required
                    placeholder="Enter 6-digit code"
                    className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-mono text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
                  />
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-2">
                  We sent a confirmation code to <span className="font-medium text-light-on-surface dark:text-dark-on-surface">{email}</span>. Check your spam folder if you do not see it.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] py-gutter-sm px-gutter-md rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-gutter-sm"
              >
                {loading ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-current border-t-transparent" />
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    <span>Verify Email</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsVerifying(false)}
                className="w-full min-h-[44px] font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface underline"
              >
                Back to Sign Up
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-gutter-md">
              <div>
                <label htmlFor="email" className="block font-label text-label-md text-light-on-surface dark:text-dark-on-surface mb-1.5">
                  Email
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                  <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="block font-label text-label-md text-light-on-surface dark:text-dark-on-surface mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-light-on-surface-variant dark:text-dark-on-surface-variant" aria-hidden="true" />
                  <input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    placeholder="Enter your password"
                    className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:border-light-primary dark:focus:border-dark-primary transition-colors duration-state-change"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[44px] py-gutter-sm px-gutter-md rounded-md bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 transition-opacity duration-state-change disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-gutter-sm"
              >
                {loading ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-current border-t-transparent" />
                ) : (
                  <>
                    {isLogin ? <LogIn className="h-4 w-4" aria-hidden="true" /> : <UserPlus className="h-4 w-4" aria-hidden="true" />}
                    <span>{isLogin ? 'Sign In' : 'Create Account'}</span>
                  </>
                )}
              </button>
            </form>
          )}

          <div className="mt-gutter-lg pt-gutter-md border-t border-light-outline-variant dark:border-dark-outline-variant text-center">
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {isLogin ? "Don't have an account?" : 'Already have an account?'}
            </p>
            <button
              type="button"
              onClick={() => setIsLogin(!isLogin)}
              className="inline-flex items-center justify-center min-h-[44px] px-3 font-label text-label-md text-light-on-surface dark:text-dark-on-surface hover:underline mt-0.5"
            >
              {isLogin ? 'Sign up here' : 'Sign in here'}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Auth;
