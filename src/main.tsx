import React, { StrictMode, Component } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DarkModeProvider } from "@/components/DarkModeProvider";
import { ShoppingCartProvider } from "@/components/ShoppingCartProvider";
import { AIAssistantProvider } from "@/contexts/AIAssistantContext";
import App from "./App.tsx";
import "./styles/critical.css";
import "./styles/components.css";
import "./styles/animations.css";
import "./styles/print.css";
import { initializePerformanceMonitoring } from "@/utils/performanceMonitor";

// ResizeObserver loop notices are benign browser timing messages (canvas/3D resizes); never surface them as errors.
if (typeof window !== "undefined") {
  window.addEventListener("error", (e) => {
    if (typeof e.message === "string" && e.message.includes("ResizeObserver loop")) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
}

// Image download guard (founder order 2026-11-15): site photos carry a baked-in
// watermark; this adds the friction layer on top — no right-click "Save image",
// no drag-out, no long-press save on images. It cannot stop screenshots (no
// website can), it stops the casual one-click copy.
if (typeof window !== "undefined") {
  const isImageTarget = (t: EventTarget | null) =>
    t instanceof Element && (t.tagName === "IMG" || t.closest("img, picture") !== null);
  document.addEventListener("contextmenu", (e) => { if (isImageTarget(e.target)) e.preventDefault(); });
  document.addEventListener("dragstart", (e) => { if (isImageTarget(e.target)) e.preventDefault(); });
}

// Deploy-skew guard (founder hit this 2026-10-31, and again 2026-11-03):
// when a new deploy lands while a visitor is mid-session, their page can
// request a lazy chunk the new build replaced — the import fails and the
// app shows its error page. Vite reports that as `vite:preloadError`;
// the cure is one automatic reload onto the fresh build. The handler
// MUST preventDefault(): Vite rethrows the error when the event is not
// prevented, which is what put the error page on screen in the first
// place. The loop guard is time-boxed, not once-per-session: with
// several deploys in a day, a once-ever flag left later deploys
// unprotected (the 2026-11-03 catalog outage — every lazy route errored
// for the rest of the founder's tab session). A genuine reload loop
// re-errors within seconds; separate deploys are minutes apart.
if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    // Never reload out from under a quote being edited: the quote editor
    // holds the admin's work in the page, and a deploy landing mid-edit
    // used to wipe every edit with this reload (founder, 2026-11-24).
    // The editor flags document.body.dataset.quoteOpen while it is open
    // and persists a restorable draft of the edits, so with the error
    // prevented the session simply continues on the current build.
    if (typeof document !== "undefined" && document.body?.dataset?.quoteOpen === "true") return;
    try {
      // Once per BUILD, not merely once per 20 seconds (founder, 2026-12-15:
      // on a heavy shipping day the time-box alone looped her — deploy after
      // deploy, plus the edge flapping between generations, re-armed the
      // reload every time she had spent ~a minute re-configuring, so the
      // Studio reloaded under her again and again and no product could be
      // configured). The reload is now keyed to the entry build that is
      // actually running: one automatic reload per build cures that build's
      // deploy skew; a second failure on the SAME build never reloads again
      // (the error stays prevented and the session continues), and a
      // genuinely new build re-arms exactly one reload.
      const entrySrc = document.querySelector('script[type="module"][src]')?.getAttribute("src") || "dev";
      if (sessionStorage.getItem("wl_preload_reloaded_for") === entrySrc) return;
      const last = Number(sessionStorage.getItem("wl_preload_reloaded_at") || 0);
      if (Date.now() - last < 20000) return; // just reloaded — a loop, let it surface
      sessionStorage.setItem("wl_preload_reloaded_for", entrySrc);
      sessionStorage.setItem("wl_preload_reloaded_at", String(Date.now()));
      window.location.reload();
    } catch { /* storage unavailable — the error is prevented; a manual refresh cures */ }
  });
}

// Defensive DOM patch: browser page-translation (Chrome/Google Translate) and
// some extensions rewrite text nodes inside React-managed DOM. React then
// crashes with "Failed to execute 'removeChild' on 'Node'" because the node
// was already moved. Swallow those mismatches instead of crashing the app.
if (typeof Node !== "undefined" && Node.prototype) {
  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(child: T): T {
    if (child.parentNode !== this) {
      console.warn("removeChild skipped: node is not a child of this parent", child);
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(newNode: T, referenceNode: Node | null): T {
    if (referenceNode && referenceNode.parentNode !== this) {
      console.warn("insertBefore skipped: reference node is not a child of this parent", referenceNode);
      return newNode;
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

// Error Boundary for debugging white screen issues
interface ErrorBoundaryState {
  hasError: boolean;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    console.error('ErrorBoundary caught an error:', error);
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary details:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      // In production, show a friendly non-alarming message
      if (!import.meta.env.DEV) {
        return (
          <div style={{ 
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            zIndex: 9999, backgroundColor: '#fff', color: '#333',
            padding: '20px', fontFamily: 'Arial', fontSize: '16px',
            textAlign: 'center', display: 'flex', flexDirection: 'column',
            justifyContent: 'center', alignItems: 'center'
          }}>
            <div style={{ maxWidth: '500px', width: '100%' }}>
              <h2 style={{ color: '#333', marginBottom: '15px', fontSize: '22px' }}>Something went wrong</h2>
              <p style={{ marginBottom: '20px', color: '#666' }}>We're sorry for the inconvenience. Please try refreshing the page.</p>
              <button 
                onClick={() => window.location.reload()} 
                style={{ 
                  padding: '12px 24px', backgroundColor: '#0ea5e9', color: 'white', 
                  border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '14px'
                }}
              >
                Refresh Page
              </button>
            </div>
          </div>
        );
      }

      // Dev environment: show detailed red debug overlay
      return (
        <div style={{ 
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          zIndex: 9999, backgroundColor: 'rgba(0,0,0,0.9)', color: 'white',
          padding: '20px', fontFamily: 'Arial', fontSize: '16px',
          textAlign: 'center', display: 'flex', flexDirection: 'column',
          justifyContent: 'center', alignItems: 'center'
        }}>
          <div style={{
            backgroundColor: '#1a1a1a', border: '2px solid #ff4444',
            borderRadius: '8px', padding: '30px', maxWidth: '600px', width: '100%'
          }}>
            <h2 style={{ color: '#ff4444', marginBottom: '15px' }}>Runtime Error Detected</h2>
            <p style={{ marginBottom: '20px' }}>An error occurred while rendering the page. This debugging overlay helps identify white screen issues.</p>
            <button 
              onClick={() => window.location.reload()} 
              style={{ 
                marginTop: '10px', padding: '12px 24px', backgroundColor: '#007bff', 
                color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '14px'
              }}
            >
              Refresh Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

// No refetch/remount churn when the user comes back to the tab
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      staleTime: 5 * 60 * 1000,
    },
  },
});

// Register service worker for caching static assets (DISABLED - preventing white screen)
// Service worker disabled to prevent caching issues causing white screen
if (false && 'serviceWorker' in navigator && import.meta.env.PROD && import.meta.env.VITE_ENABLE_SW) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then((registration) => {
        console.log('SW registered: ', registration);
      })
      .catch((registrationError) => {
        console.log('SW registration failed: ', registrationError);
      });
  });
}

// Initialize performance monitoring
initializePerformanceMonitoring();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <DarkModeProvider>
            <BrowserRouter>
              <ShoppingCartProvider>
                <AIAssistantProvider>
                  <App />
                </AIAssistantProvider>
                <Toaster />
                <Sonner position="top-right" duration={3000} />
              </ShoppingCartProvider>
            </BrowserRouter>
          </DarkModeProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>
);