import React, { useState } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  Lock,
  Mail,
  User,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  KeyRound,
} from 'lucide-react';
import { auth, signInWithGoogleSmart } from '../lib/firebase';
import { buildProvisionalUserProfile, ensureUserDocuments } from '../lib/marketplaceService';
import { formatFriendlyAuthError } from '../lib/adminOtpService';
import type { LegalPageKey, UserPrivate } from '../types/marketplace';

interface UserAuthGateProps {
  onSuccess: (user?: FirebaseUser, profile?: UserPrivate) => void;
  accountDeletedNotice?: string | null;
  onOpenLegalPage?: (pageKey: LegalPageKey) => void;
}

export function UserAuthGate({
  onSuccess,
  accountDeletedNotice,
  onOpenLegalPage,
}: UserAuthGateProps) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const validatePassword = (pwd: string): string | null => {
    if (pwd.length < 6) return 'Nenosiri (password) lazima liwe na angalau herufi au namba 6.';
    return null;
  };

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const { credential, redirected } = await signInWithGoogleSmart(auth);
      const targetUser = credential?.user || auth.currentUser;
      if (!redirected && targetUser) {
        onSuccess(targetUser, buildProvisionalUserProfile(targetUser));
        void ensureUserDocuments(targetUser).catch((docErr) => {
          console.warn('ensureUserDocuments warning:', docErr);
        });
      }
    } catch (err) {
      setError(formatFriendlyAuthError(err, 'market'));
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Tafadhali weka barua pepe (email) iliyo sahihi.');
      return;
    }

    if (mode === 'signup') {
      if (!name.trim()) {
        setError('Tafadhali andika jina lako kamili.');
        return;
      }
      const pwdErr = validatePassword(password);
      if (pwdErr) {
        setError(pwdErr);
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setNotice(
          `Link ya kuweka neno jipya la siri imetumwa kwenye barua pepe yako (${trimmedEmail}). Tafadhali kagua inbox au spam folder yako.`
        );
        return;
      }

      if (mode === 'signup') {
        const cleanName = name.trim().slice(0, 80);
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        const provisional = buildProvisionalUserProfile(cred.user, cleanName);
        onSuccess(cred.user, provisional);
        void (async () => {
          if (cleanName) {
            await updateProfile(cred.user, { displayName: cleanName }).catch((updateErr) => {
              console.warn('updateProfile displayName failed:', updateErr);
            });
          }
          await ensureUserDocuments(cred.user).catch((docErr) => {
            console.warn('ensureUserDocuments warning on signup:', docErr);
          });
        })();
        return;
      }

      // mode === 'signin'
      const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      onSuccess(cred.user, buildProvisionalUserProfile(cred.user));
      void ensureUserDocuments(cred.user).catch((docErr) => {
        console.warn('ensureUserDocuments warning on signin:', docErr);
      });
    } catch (err) {
      setError(formatFriendlyAuthError(err, 'market'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0D0F13] text-[#F3F4F6] flex flex-col justify-between relative overflow-hidden select-none">
      {/* Background ambient lighting */}
      <div className="absolute top-[-10%] left-1/2 -translate-x-1/2 w-[700px] h-[400px] bg-gradient-to-b from-emerald-500/10 via-emerald-500/5 to-transparent rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[500px] h-[500px] bg-gradient-to-tl from-cyan-500/5 via-emerald-500/5 to-transparent rounded-full blur-3xl pointer-events-none" />

      {/* Main Container */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-6 z-10 my-auto">
        <div className="w-full max-w-md bg-[#13161D]/90 backdrop-blur-xl border border-white/10 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
          
          {/* Brand & Logo Header */}
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center relative mb-1">
              <div className="absolute inset-0 rounded-2xl bg-emerald-500/20 blur-md" />
              <img
                src={`${import.meta.env.BASE_URL}pwa-512x512.png?v=bot3`}
                alt="Vortex"
                className="w-16 h-16 rounded-2xl border border-white/15 relative z-10 shadow-lg object-cover bg-[#0D0F13]"
              />
              <span className="absolute -bottom-1 -right-1 bg-emerald-500 text-[#0D0F13] p-1 rounded-full border-2 border-[#13161D] z-20 shadow">
                <ShieldCheck className="w-3.5 h-3.5" />
              </span>
            </div>

            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-[11px] font-bold tracking-wide uppercase mb-1">
                <Sparkles className="w-3 h-3" />
                Vortex Premium Market
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                {mode === 'signin'
                  ? 'Ingia Kwenye Akaunti Yako'
                  : mode === 'signup'
                  ? 'Fungua Akaunti Mpya'
                  : 'Rudisha Nenosiri Lako'}
              </h1>
              <p className="text-xs text-[#9CA3AF] max-w-xs mx-auto mt-1 leading-relaxed">
                {mode === 'signin'
                  ? 'Ingia ili uweze kuangalia apps, michezo, na kupakua APKs salama.'
                  : mode === 'signup'
                  ? 'Jiunge sasa bure ufurahie upakuaji wa haraka na salama.'
                  : 'Weka barua pepe yako ili kupokea link ya nenosiri jipya.'}
              </p>
            </div>
          </div>

          {/* Account Deleted Alert Notice */}
          {accountDeletedNotice && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
              <span>{accountDeletedNotice}</span>
            </div>
          )}

          {/* Error & Notice Banners */}
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2.5 animate-fadeIn">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-start gap-2.5 animate-fadeIn">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {/* Fast 1-Click Google Sign-In */}
          {mode !== 'reset' && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={busy}
                className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl bg-white text-[#1F2937] hover:bg-gray-100 font-semibold text-xs transition-all active:scale-[0.99] shadow-md disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#1F2937]" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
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
                )}
                <span>Endelea na Google</span>
              </button>

              <div className="relative flex items-center justify-center">
                <div className="border-t border-white/10 w-full" />
                <span className="bg-[#13161D] px-3 text-[11px] text-[#9CA3AF] uppercase tracking-wider whitespace-nowrap absolute">
                  au kwa barua pepe
                </span>
              </div>
            </div>
          )}

          {/* Mode Tabs */}
          {mode !== 'reset' && (
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-black/40 border border-white/10 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                  setNotice('');
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-all ${
                  mode === 'signin'
                    ? 'bg-emerald-500 text-[#0D0F13] shadow font-bold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                Ingia (Sign In)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                  setNotice('');
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-all ${
                  mode === 'signup'
                    ? 'bg-emerald-500 text-[#0D0F13] shadow font-bold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                Jisajili (Register)
              </button>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-[#D1D5DB] block">
                  Jina Kamili
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="mf. Juma Hamisi"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder:text-[#6B7280] focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#D1D5DB] block">
                Barua Pepe (Email)
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="jina@gmail.com"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder:text-[#6B7280] focus:outline-none focus:border-emerald-500 transition-colors"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-[#D1D5DB] block">
                    Nenosiri (Password)
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setError('');
                        setNotice('');
                      }}
                      className="text-[11px] text-emerald-400 hover:underline"
                    >
                      Umesahau nenosiri?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Angalau herufi 6"
                    className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-black/40 border border-white/10 text-xs text-white placeholder:text-[#6B7280] focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="p-1.5 text-[#9CA3AF] hover:text-white absolute right-2 top-1/2 -translate-y-1/2 rounded-lg"
                    aria-label={showPassword ? 'Ficha nenosiri' : 'Onyesha nenosiri'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {mode === 'reset' && (
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError('');
                    setNotice('');
                  }}
                  className="text-xs text-emerald-400 hover:underline inline-flex items-center gap-1"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Rudi Kwenye Kuingia</span>
                </button>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#0D0F13] font-bold text-xs transition-all shadow-lg shadow-emerald-500/20 active:scale-[0.99] flex items-center justify-center gap-2 disabled:opacity-60 mt-2"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Inapakia...</span>
                </>
              ) : mode === 'signin' ? (
                <span>Ingia Kwenye Vortex</span>
              ) : mode === 'signup' ? (
                <span>Kamilisha Usajili</span>
              ) : (
                <span>Tuma Link ya Nenosiri Jipya</span>
              )}
            </button>
          </form>

          {/* Security & Verification Guarantee */}
          <div className="pt-2 border-t border-white/10">
            <div className="flex items-center justify-center gap-4 text-[10px] text-[#9CA3AF]">
              <span className="flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                Firebase Auth
              </span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                AI Sentinel Verified
              </span>
              <span>•</span>
              <span>256-Bit SSL</span>
            </div>
          </div>
        </div>
      </div>

      {/* Footer Legal & Privacy Links */}
      <footer className="p-4 text-center text-[11px] text-[#9CA3AF] z-10 space-y-1">
        <div className="flex items-center justify-center gap-3">
          {onOpenLegalPage && (
            <>
              <button
                type="button"
                onClick={() => onOpenLegalPage('terms')}
                className="hover:text-emerald-400 transition-colors underline"
              >
                Vigezo na Masharti
              </button>
              <span>•</span>
              <button
                type="button"
                onClick={() => onOpenLegalPage('privacy')}
                className="hover:text-emerald-400 transition-colors underline"
              >
                Sera ya Faragha
              </button>
            </>
          )}
        </div>
        <p className="text-[10px] text-[#6B7280]">
          © {new Date().getFullYear()} Vortex Premium Market. Haki zote zimehifadhiwa.
        </p>
      </footer>
    </div>
  );
}
