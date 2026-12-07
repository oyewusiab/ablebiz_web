import { lazy, Suspense } from "react";
import { PublicApp } from "./apps/PublicApp";
import { ErrorBoundary } from "./components/ErrorBoundary";

// Statically evaluated by Vite at build time:
// - VITE_APP_TARGET=public -> Rollup tree-shakes SuiteApp out completely (0 KB in dist-public/)
// - VITE_APP_TARGET=suite  -> Standalone SuiteApp
// - VITE_APP_TARGET=combined -> PublicApp + lazy-loaded SuiteApp on /admin/*
const LazySuiteApp =
  import.meta.env.VITE_APP_TARGET === "public"
    ? null
    : lazy(() => import("./apps/SuiteApp"));

function SuiteBootLoader() {
  return (
    <div className="flex h-screen items-center justify-center bg-[#061738] text-white">
      <div className="flex flex-col items-center gap-3">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-amber-500 border-t-transparent" />
        <p className="text-sm font-medium text-slate-300">Loading ABLEBIZ Suite...</p>
      </div>
    </div>
  );
}

export default function App() {
  if (import.meta.env.VITE_APP_TARGET === "public" || !LazySuiteApp) {
    return <PublicApp />;
  }

  if (import.meta.env.VITE_APP_TARGET === "suite") {
    return (
      <ErrorBoundary title="ABLEBIZ Suite failed to initialize">
        <Suspense fallback={<SuiteBootLoader />}>
          <LazySuiteApp standalone />
        </Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <PublicApp
      adminSlot={
        <ErrorBoundary title="ABLEBIZ Suite failed to load">
          <Suspense fallback={<SuiteBootLoader />}>
            <LazySuiteApp />
          </Suspense>
        </ErrorBoundary>
      }
    />
  );
}
