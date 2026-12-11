import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "@/lib/errorTracking";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

// Last-resort catch for render errors anywhere in the app: show a way out
// instead of a blank page, and report the crash.
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportError(error, { componentStack: info.componentStack });
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div role="alert" className="flex min-h-screen items-center justify-center bg-muted px-6">
        <div className="max-w-md text-center">
          <h1 className="mb-3 text-3xl font-medium font-display">Something went wrong</h1>
          <p className="mb-6 text-muted-foreground">
            The page hit an error. Reloading usually fixes it; your saved audits are safe.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90"
          >
            Reload the page
          </button>
        </div>
      </div>
    );
  }
}
