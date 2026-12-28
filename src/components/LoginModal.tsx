import React, { useState } from 'react';
import {
  ShieldCheck,
  Mail,
  Lock,
  LogIn,
  KeyRound,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  auth,
  firebaseConfig,
  googleProvider,
  verifyAdminRecord,
} from '../firebase';
import {
  signInWithPopup,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import { AdminProfile } from '../types';

interface LoginModalProps {
  onLoginSuccess: (admin: AdminProfile) => void;
  externalError?: string;
}

export const LoginModal: React.FC<LoginModalProps> = ({ onLoginSuccess, externalError }) => {
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const displayError = error || externalError || '';

  const formatAuthError = (err: any, uid?: string): string => {
    const code = err?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'Google sign-in popup was closed. Please try again.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Sign-in popup was blocked by your browser. Allow popups for this site and retry.';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'This domain is not authorized in Firebase Console → Authentication → Settings → Authorized domains.';
    }
    if (code === 'auth/operation-not-allowed') {
      return 'This sign-in method is not enabled yet in Firebase Console → Authentication → Sign-in method. Please use Google Sign-In or enable Email/Password.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'Invalid email or password. Enable Email/Password in Firebase Console or use Google Sign-In.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many failed attempts. Please wait a few minutes or use Forgot Password.';
    }
    if (code === 'auth/user-disabled') {
      return 'This administrator account has been disabled in Firebase Authentication.';
    }
    if (code === 'auth/invalid-email') {
      return 'Please enter a valid email address.';
    }
    if (code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
      return 'Firebase configuration error: please check your Firebase setup.';
    }
    const rawMsg = err?.message || '';
    if (code === 'permission-denied' || rawMsg.toLowerCase().includes('insufficient permissions')) {
      const targetPath = uid ? `/admins/${uid}` : '/admins/{uid}';
      return `Missing or insufficient permissions on ${targetPath} in project "${firebaseConfig.projectId}".`;
    }
    return rawMsg || 'Authentication failed. Please verify your admin credentials.';
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError('');
    setSuccessMsg('');
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      try {
        const adminProfile = await verifyAdminRecord(cred.user);
        onLoginSuccess(adminProfile);
      } catch (adminErr: any) {
        const uid = cred.user.uid;
        await signOut(auth);
        setError(formatAuthError(adminErr, uid));
      }
    } catch (err: any) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccessMsg('');
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      try {
        const adminProfile = await verifyAdminRecord(cred.user);
        onLoginSuccess(adminProfile);
      } catch (adminErr: any) {
        const uid = cred.user.uid;
        await signOut(auth);
        setError(formatAuthError(adminErr, uid));
      }
    } catch (err: any) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccessMsg('');
    try {
      await sendPasswordResetEmail(auth, resetEmail.trim());
      setSuccessMsg(
        `Password reset link sent to ${resetEmail.trim()}. Check your inbox (and spam folder) to set a new password.`
      );
    } catch (err: any) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#0F2957] via-[#133570] to-[#0B1E40] p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-100">
        <div className="bg-gradient-to-r from-[#0F2957] to-[#1D4ED8] p-8 text-white text-center relative overflow-hidden">
          <div className="absolute -right-8 -bottom-8 w-32 h-32 bg-white/10 rounded-full blur-xl pointer-events-none" />
          <div className="w-16 h-16 bg-white/10 rounded-2xl flex items-center justify-center mx-auto mb-4 backdrop-blur-md border border-white/20 shadow-inner">
            <ShieldCheck className="w-8 h-8 text-blue-200" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">EduID Admin Pro</h2>
          <p className="text-blue-100 text-xs mt-1">
            Restricted Administrator Portal
          </p>
          <p className="text-blue-200/90 text-[10px] font-mono mt-1.5 truncate">
            {firebaseConfig.projectId} • {firebaseConfig.firestoreDatabaseId}
          </p>
        </div>

        <div className="p-8 space-y-5">
          {displayError && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs p-3 rounded-xl leading-relaxed break-words">
              {displayError}
            </div>
          )}

          {successMsg && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3 rounded-xl flex items-start space-x-2 leading-relaxed">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {mode === 'login' ? (
            <div className="space-y-4">
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="w-full bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 font-semibold py-3 px-4 rounded-xl shadow-sm transition flex items-center justify-center space-x-3 text-sm disabled:opacity-60"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>{loading ? 'Verifying Admin...' : 'Continue with Google'}</span>
              </button>

              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowEmailForm((prev) => !prev)}
                  className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 py-1.5 transition"
                >
                  <span>Sign in with Email & Password</span>
                  {showEmailForm ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>

                {showEmailForm && (
                  <form onSubmit={handleEmailLogin} className="space-y-4 mt-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                        Admin Email
                      </label>
                      <div className="relative">
                        <Mail className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                        <input
                          type="email"
                          required
                          autoComplete="username"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="Enter authorized admin email"
                          className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:bg-white transition"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setResetEmail(email);
                            setError('');
                            setSuccessMsg('');
                            setMode('reset');
                          }}
                          className="text-xs font-semibold text-[#1D4ED8] hover:underline"
                        >
                          Forgot / Reset Password?
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                        <input
                          type="password"
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:bg-white transition"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-[#1D4ED8] hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold py-2.5 rounded-xl shadow-lg shadow-blue-500/25 transition flex items-center justify-center space-x-2 text-sm"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>{loading ? 'Verifying Admin...' : 'Sign In as Admin'}</span>
                    </button>
                  </form>
                )}
              </div>

              <p className="text-[11px] text-slate-500 text-center leading-relaxed pt-2 border-t border-slate-100">
                Sign in with your authorized Google account. Additional admins must be registered under <span className="font-mono text-slate-700">/admins/{'{uid}'}</span>.
              </p>
            </div>
          ) : (
            <form onSubmit={handleResetPassword} className="space-y-4">
              <div className="flex items-center space-x-2 text-slate-800">
                <KeyRound className="w-4 h-4 text-[#1D4ED8]" />
                <h3 className="text-sm font-bold">Reset Administrator Password</h3>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                Enter your Firebase Authentication email address to receive a password reset link.
              </p>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                  Admin Email
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="admin@yourdomain.com"
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:bg-white transition"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#0F2957] hover:bg-blue-900 disabled:bg-slate-400 text-white font-semibold py-2.5 rounded-xl shadow transition flex items-center justify-center space-x-2 text-sm"
              >
                <KeyRound className="w-4 h-4" />
                <span>{loading ? 'Sending Reset Email...' : 'Send Password Reset Email'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setError('');
                  setSuccessMsg('');
                  setMode('login');
                }}
                className="w-full text-xs font-semibold text-slate-600 hover:text-slate-900 py-2 flex items-center justify-center space-x-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Admin Login</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
