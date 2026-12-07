import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RefreshCw, Home } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Changing this key (e.g. location.pathname) automatically clears prior error state on route navigation. */
  resetKey?: string;
  /** Optional title for contextual workspace framing. */
  title?: string;
  /** Optional fallback navigation handler (e.g. back to /admin/dashboard). */
  onNavigateHome?: () => void;
  /** Optional retry hook called before resetting error state. */
  onRetry?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  isChunkError: boolean;
}

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const msg = String((err as any)?.message || err).toLowerCase();
  const name = String((err as any)?.name || "").toLowerCase();
  return (
    name.includes("chunkloaderror") ||
    msg.includes("chunkloaderror") ||
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("importing a module script failed") ||
    msg.includes("error loading dynamically imported module") ||
    msg.includes("loading chunk")
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, isChunkError: false };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const normalizedError = error instanceof Error ? error : new Error(String(error || "Unexpected render error"));
    return {
      hasError: true,
      error: normalizedError,
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[ErrorBoundary] Caught rendering error:", error, errorInfo.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null, isChunkError: false });
    }
  }

  private handleReset = () => {
    try {
      this.props.onRetry?.();
    } catch {
      // Ignore retry callback errors
    }
    this.setState({ hasError: false, error: null, isChunkError: false });
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, error: null, isChunkError: false });
    if (this.props.onNavigateHome) {
      this.props.onNavigateHome();
    } else if (typeof window !== "undefined") {
      window.location.assign("/admin/dashboard");
    }
  };

  render() {
    if (this.state.hasError) {
      const { isChunkError, error } = this.state;
      const heading = isChunkError
        ? "Application Update Available"
        : this.props.title || "This workspace view encountered an error";
      const description = isChunkError
        ? "A newer version of ABLEBIZ Suite was deployed while this tab was open, so a cached script bundle could not be loaded. Click below to retry or load the updated build."
        : error?.message || "An unexpected error occurred while rendering this section.";

      return (
        <div
          role="alert"
          className="mx-auto my-8 max-w-xl rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm"
        >
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-red-200 bg-red-50 text-red-600">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">{heading}</h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">{description}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A2558] px-4 py-2 text-xs font-bold text-white hover:bg-[#061738] transition"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry View</span>
            </button>
            <button
              type="button"
              onClick={this.handleGoHome}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
            >
              <Home className="h-3.5 w-3.5" />
              <span>Back to Dashboard</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
