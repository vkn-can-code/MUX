import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import React, { Component, type ErrorInfo, type ReactNode } from "react";

import { Button } from "./ui/button";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Shown in the message, e.g. "this page". */
  scope?: string;
  /** Called by "Go home"; when omitted the button reloads the app at the home route. */
  onGoHome?: () => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches render crashes so a broken page shows a recovery screen instead of a
 * blank window. Key it by route so navigating away clears the error.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[error-boundary]", error, info.componentStack);
  }

  private retry = () => {
    this.setState({ error: null });
  };

  private goHome = () => {
    if (this.props.onGoHome) {
      this.setState({ error: null });
      this.props.onGoHome();
      return;
    }
    window.location.hash = "#/";
    window.location.reload();
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div
        role="alert"
        className="flex min-h-[60vh] flex-1 flex-col items-center justify-center gap-4 p-8 text-center"
      >
        <AlertTriangle className="h-10 w-10 text-destructive" />
        <div className="max-w-md space-y-1">
          <h2 className="text-lg font-semibold">
            Something broke on {this.props.scope ?? "this page"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Try again, or go back to Home. If it keeps happening, report it from the Bugs page.
          </p>
          <p className="break-words pt-2 font-mono text-xs text-muted-foreground/70">
            {error.message}
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" onClick={this.retry} className="gap-2">
            <RotateCcw className="h-4 w-4" />
            Try again
          </Button>
          <Button type="button" variant="outline" onClick={this.goHome} className="gap-2">
            <Home className="h-4 w-4" />
            Go home
          </Button>
        </div>
      </div>
    );
  }
}
