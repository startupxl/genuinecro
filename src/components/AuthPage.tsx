import { useState } from "react";
import { Mail, Lock, User, ArrowLeft } from "lucide-react";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  signInWithPopup,
  GoogleAuthProvider,
  sendPasswordResetEmail,
} from "firebase/auth";
import { auth } from "@/integrations/firebase/client";
import { toast } from "sonner";
import BrandLogo from "@/components/BrandLogo";

interface AuthPageProps {
  onBack: () => void;
  message?: string;
  initialMode?: "login" | "signup";
}

const googleProvider = new GoogleAuthProvider();

const AuthPage = ({ onBack, message, initialMode = "login" }: AuthPageProps) => {
  const [mode, setMode] = useState<"login" | "signup" | "forgot">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email, password);
      toast.success("Signed in");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sign in failed");
    }
    setLoading(false);
  };

  const handleEmailSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(credential.user, { displayName: name });
      await sendEmailVerification(credential.user);
      toast.success("Account created. Check your inbox to confirm your email.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sign up failed");
    }
    setLoading(false);
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Google sign-in failed");
    }
    setLoading(false);
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email, {
        url: `${window.location.origin}/reset-password`,
        handleCodeInApp: true,
      });
      toast.success("Check your inbox for a link to reset your password.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send reset link");
    }
    setLoading(false);
  };

  const heading =
    mode === "forgot" ? "Reset your password" : mode === "login" ? "Sign in" : "Create your account";
  const subline =
    mode === "forgot"
      ? "Enter your email and we’ll send you a link to choose a new one."
      : mode === "login"
        ? "Sign in to see your audits and fixes."
        : "A free account includes 3 audits every 30 days. No card needed.";

  return (
    <div className="flex min-h-svh bg-background">
      <main className="flex-1 flex flex-col px-5 sm:px-10 py-6 lg:max-w-[34rem] xl:max-w-[38rem]">
        <div className="flex items-center justify-between">
          <BrandLogo />
          <button
            onClick={onBack}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-3 w-3" />
            Back
          </button>
        </div>

        <div className="flex-1 flex items-center py-10">
          <div className="w-full max-w-sm mx-auto lg:mx-0">
            {message && (
              <p className="auth-callout mb-6 text-sm text-foreground">{message}</p>
            )}

            <h1 className="font-display text-[2.25rem] leading-[1.05] text-foreground">{heading}</h1>
            <p className="text-sm text-muted-foreground mt-2 mb-7">{subline}</p>

            {mode === "forgot" ? (
              <form onSubmit={handleForgotPassword} className="space-y-3">
                <label htmlFor="auth-email" className="sr-only">Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="field w-full pl-10"
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary-hover transition-colors active:translate-y-px disabled:opacity-50"
                >
                  {loading ? "Sending…" : "Send reset link"}
                </button>
                <button
                  type="button"
                  onClick={() => setMode("login")}
                  className="w-full text-xs text-muted-foreground hover:text-foreground transition-colors pt-1"
                >
                  Back to sign in
                </button>
              </form>
            ) : (
              <>
                <button
                  onClick={handleGoogleLogin}
                  disabled={loading}
                  className="w-full h-11 rounded-lg border-[1.5px] border-input bg-surface text-sm font-medium text-foreground hover:border-foreground transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                  </svg>
                  Continue with Google
                </button>

                <div className="flex items-center gap-3 my-5 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  or with email
                  <span className="h-px flex-1 bg-border" />
                </div>

                <form onSubmit={mode === "login" ? handleEmailLogin : handleEmailSignup} className="space-y-3">
                  {mode === "signup" && (
                    <>
                      <label htmlFor="auth-name" className="sr-only">Full name</label>
                      <div className="relative">
                        <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        <input
                          id="auth-name"
                          type="text"
                          autoComplete="name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Full name"
                          className="field w-full pl-10"
                          required
                        />
                      </div>
                    </>
                  )}
                  <label htmlFor="auth-email" className="sr-only">Email</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@company.com"
                      className="field w-full pl-10"
                      required
                    />
                  </div>
                  <label htmlFor="auth-password" className="sr-only">Password</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <input
                      id="auth-password"
                      type="password"
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      className="field w-full pl-10"
                      required
                      minLength={6}
                    />
                  </div>

                  {mode === "login" && (
                    <button
                      type="button"
                      onClick={() => setMode("forgot")}
                      className="text-xs text-primary hover:text-primary/80 transition-colors"
                    >
                      Forgot password?
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary-hover transition-colors active:translate-y-px disabled:opacity-50"
                  >
                    {loading ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
                  </button>
                </form>

                <p className="text-sm text-muted-foreground mt-6">
                  {mode === "login" ? (
                    <>
                      New to GenuineCRO?{" "}
                      <button onClick={() => setMode("signup")} className="text-primary font-medium hover:text-primary/80 transition-colors">
                        Create a free account
                      </button>
                    </>
                  ) : (
                    <>
                      Already have an account?{" "}
                      <button onClick={() => setMode("login")} className="text-primary font-medium hover:text-primary/80 transition-colors">
                        Sign in
                      </button>
                    </>
                  )}
                </p>
              </>
            )}
          </div>
        </div>
      </main>

      <MarkedUpExample />
    </div>
  );
};

/**
 * The landing page's "your page, marked up" example, on a made-up store. The red pen,
 * highlighter and underline play once on load; with reduced motion the finished markup shows.
 * The notes say what to change, never what it's worth: no invented uplift or revenue figures.
 */
const NOTES = [
  { title: "The button says “Submit”", text: "Buyers can’t tell what happens next. Say “Add to bag”." },
  { title: "Free returns are hidden in the fine print", text: "It’s your strongest reason to buy. Put it under the price." },
  { title: "Shipping cost is a surprise", text: "Show it on this page so checkout holds no shocks." },
];

const MarkedUpExample = () => (
  <aside
    data-testid="auth-preview-panel"
    className="hidden lg:flex flex-1 flex-col justify-center bg-secondary border-l border-border px-8 xl:px-14 py-10"
  >
    <div className="w-full max-w-[52rem] mx-auto">
      <p className="font-display text-[clamp(2rem,0.4rem+2.6vw,3.5rem)] leading-[1] tracking-[-0.03em] text-foreground" aria-hidden="true">
        The visitors are coming.
        <br />
        <span className="text-[#7b8782]">They’re just not buying.</span>
      </p>

      <figure className="auth-proof mt-8" aria-label="An example page marked up with three fixes">
        <div className="auth-proof__page" aria-hidden="true">
          <div className="auth-proof__bar"><i /><i /><i /><span>haldenhome.com/linen-duvet</span></div>
          <div className="auth-store">
            <svg className="auth-store__photo" viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" focusable="false">
              <defs>
                <linearGradient id="ap-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#E4DDD2" /><stop offset=".62" stopColor="#D8CFC1" /><stop offset=".62" stopColor="#C9BDAB" /><stop offset="1" stopColor="#BDAF9B" /></linearGradient>
                <linearGradient id="ap-l1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#F4F0E8" /><stop offset="1" stopColor="#E2D9CB" /></linearGradient>
                <linearGradient id="ap-l2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#A9B5AA" /><stop offset="1" stopColor="#8C9A8F" /></linearGradient>
                <linearGradient id="ap-l3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#C2B29B" /><stop offset="1" stopColor="#A9987F" /></linearGradient>
                <filter id="ap-sh" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="10" stdDeviation="10" floodColor="#4A3A28" floodOpacity=".28" /></filter>
              </defs>
              <rect width="400" height="500" fill="url(#ap-bg)" />
              <g filter="url(#ap-sh)">
                <path d="M70 360q0-12 12-12h236q12 0 12 12v34q0 12-12 12H82q-12 0-12-12z" fill="url(#ap-l3)" />
                <path d="M78 310q0-12 12-12h220q12 0 12 12v32q0 12-12 12H90q-12 0-12-12z" fill="url(#ap-l2)" />
                <path d="M86 262q0-12 12-12h204q12 0 12 12v32q0 12-12 12H98q-12 0-12-12z" fill="url(#ap-l1)" />
              </g>
              <path d="M96 278q104 6 208 0M88 326q112 6 224 0M80 376q120 6 240 0" stroke="#fff" strokeOpacity=".35" strokeWidth="1.2" fill="none" />
            </svg>
            <div>
              <div className="auth-store__name">Halden Home</div>
              <div className="auth-store__product">Stonewashed Linen Duvet Cover</div>
              <div className="auth-store__reviews">★★★★☆ 38 reviews</div>
              <div className="auth-store__price">$189</div>
              <div className="auth-store__buy">
                <span className="auth-store__btn">Submit</span>
                <svg className="auth-mark auth-mark--ring" viewBox="0 0 200 60" preserveAspectRatio="none"><path pathLength={1} d="M14 33C10 12 186 4 193 27c5 22-170 32-185 12C2 30 30 12 70 9" /></svg>
                <span className="auth-pin auth-pin--1">1</span>
              </div>
              <p className="auth-store__small">
                <span className="auth-marked"><span className="auth-hilite">Free returns within 30 days.</span><span className="auth-pin auth-pin--2">2</span></span>
                <br />Care instructions on label.<br />
                <span className="auth-marked">Shipping calculated at checkout.<svg className="auth-mark auth-mark--squiggle" viewBox="0 0 200 10" preserveAspectRatio="none"><path pathLength={1} d="M0 5q5-5 10 0t10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0" /></svg><span className="auth-pin auth-pin--3">3</span></span>
              </p>
            </div>
          </div>
        </div>
        <figcaption className="auth-proof__margin">
          <p className="auth-proof__head">What to fix first</p>
          <ol className="auth-notes">
            {NOTES.map((note, i) => (
              <li key={note.title} className={`auth-note auth-note--${i + 1}`}>
                <span className="auth-note__n" aria-hidden="true">{i + 1}</span>
                <div>
                  <p className="auth-note__title">{note.title}</p>
                  <p className="auth-note__text">{note.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </figcaption>
      </figure>
      <p className="text-xs text-muted-foreground mt-3">An example markup of a made-up store.</p>
    </div>
  </aside>
);

export default AuthPage;
