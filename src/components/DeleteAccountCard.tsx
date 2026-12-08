import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import {
  deleteUser,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  EmailAuthProvider,
  GoogleAuthProvider,
  type User,
} from "firebase/auth";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteAccountData, DELETE_CONFIRMATION } from "@/lib/api/account";

// Firebase only lets a login be deleted within about five minutes of signing
// in. Checking before the server deletes anything avoids wiping the data and
// then failing to remove the login.
const RECENT_SIGN_IN_MS = 4 * 60 * 1000;

function authErrorMessage(err: unknown): string | null {
  const code = (err as { code?: string })?.code;
  if (code === "auth/wrong-password" || code === "auth/invalid-credential" || code === "auth/invalid-login-credentials") {
    return "That password isn't right.";
  }
  if (code === "auth/user-mismatch") return "Sign in with the same account you're deleting.";
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return null;
  if (code === "auth/too-many-requests") return "Too many attempts. Wait a few minutes and try again.";
  return err instanceof Error ? err.message : "Something went wrong. Try again.";
}

interface DeleteAccountCardProps {
  user: User;
  hasPaidPlan: boolean;
}

const DeleteAccountCard = ({ user, hasPaidPlan }: DeleteAccountCardProps) => {
  const navigate = useNavigate();
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const usesPassword = user.providerData.some((p) => p.providerId === "password");
  const confirmed = confirmation === DELETE_CONFIRMATION;

  const runDeletion = async () => {
    setWorking(true);
    setError(null);
    try {
      const { authTime } = await user.getIdTokenResult();
      if (Date.now() - new Date(authTime).getTime() > RECENT_SIGN_IN_MS) {
        setNeedsSignIn(true);
        return;
      }
      const { mailingList } = await deleteAccountData(user);
      await deleteUser(user);
      toast.success("Your account and data have been deleted.");
      if (mailingList === "failed" || mailingList === "not_configured") {
        toast.warning("We couldn't confirm you're off our mailing list. If you get an email from us, use its unsubscribe link.");
      }
      navigate("/", { replace: true });
    } catch (err) {
      if ((err as { code?: string })?.code === "auth/requires-recent-login") {
        setNeedsSignIn(true);
        setError("Your data has been deleted. Sign in again to finish removing your login.");
        return;
      }
      setError(authErrorMessage(err));
    } finally {
      setWorking(false);
    }
  };

  const signInAgainAndDelete = async () => {
    setWorking(true);
    setError(null);
    try {
      if (usesPassword) {
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? "", password));
      } else {
        await reauthenticateWithPopup(user, new GoogleAuthProvider());
      }
    } catch (err) {
      setError(authErrorMessage(err));
      setWorking(false);
      return;
    }
    setNeedsSignIn(false);
    setPassword("");
    await runDeletion();
  };

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="text-lg">Delete account</CardTitle>
        <CardDescription>
          Permanently delete your account and everything in it. This can't be undone.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          We delete your profile, audits, action items, monitoring settings and alerts, shared report links, funnels,
          App Audit screenshots and your Google Analytics connection, and unsubscribe you from our emails.
          {hasPaidPlan && " Your PayPal subscription is cancelled first, so you won't be charged again."}
        </p>

        {needsSignIn ? (
          <div className="space-y-3" role="group" aria-label="Sign in again">
            <p className="text-sm text-foreground">
              For your security, sign in again to delete your account.
            </p>
            {usesPassword ? (
              <div className="space-y-2">
                <Label htmlFor="delete-password">Password for {user.email}</Label>
                <Input
                  id="delete-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            ) : null}
            <div className="flex gap-2">
              <Button
                variant="destructive"
                onClick={signInAgainAndDelete}
                disabled={working || (usesPassword && !password)}
                className="gap-2"
              >
                {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {usesPassword ? "Sign in and delete account" : "Sign in with Google and delete account"}
              </Button>
              <Button
                variant="outline"
                disabled={working}
                onClick={() => {
                  setNeedsSignIn(false);
                  setPassword("");
                  setError(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="delete-confirmation">
                Type <span className="font-mono font-semibold">{DELETE_CONFIRMATION}</span> to confirm
              </Label>
              <Input
                id="delete-confirmation"
                autoComplete="off"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </div>
            <Button variant="destructive" onClick={runDeletion} disabled={!confirmed || working} className="gap-2">
              {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Delete my account
            </Button>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
};

export default DeleteAccountCard;
