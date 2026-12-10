import { Navigate, useNavigate } from "react-router-dom";
import AuthPage from "@/components/AuthPage";
import { useAuth } from "@/hooks/useAuth";

/**
 * Direct links to the sign-in screen (/signin) and the sign-up screen (/signup),
 * so genuinecro.com's "Sign in" link opens the form instead of the audit box.
 * Someone already signed in goes straight into the app.
 */
const SignIn = ({ mode = "login" }: { mode?: "login" | "signup" }) => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  if (loading) return null;
  if (user) return <Navigate to="/dashboard" replace />;
  return <AuthPage initialMode={mode} onBack={() => navigate("/")} />;
};

export default SignIn;
