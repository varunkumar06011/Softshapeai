// ─────────────────────────────────────────────────────────────────────────────
// App.jsx — Main application component with routing for all portals
// ─────────────────────────────────────────────────────────────────────────────
// Root component that defines the routing structure for the Softshape POS app.
// Supports multiple portals via a single React Router setup:
//   - Admin Dashboard (/admin/*) — full restaurant management
//   - Cashier Dashboard (/cashier/*) — billing and settlement
//   - Captain App (/captain/*) — order taking and table management
//   - User Menu (/menu/*) — customer-facing QR code menu
//   - Print Station (/print-station/*) — print agent management
//   - Onboarding Wizard (/onboard/*) — restaurant registration flow
//
// Auth flow:
//   1. User lands on Portal Selection page (chooses Admin/Captain/Cashier)
//   2. Login screen authenticates with email/password or PIN
//   3. JWT token stored in localStorage, validated client-side on each load
//   4. Role-based redirect: ADMIN/OWNER → admin, CASHIER → cashier, CAPTAIN → captain
//
// Wrapped in AuthProvider (auth state) and SyncStatusProvider (offline sync).
// Uses Framer Motion for page transitions and Sentry for error tracking.
// ─────────────────────────────────────────────────────────────────────────────

import { useState, useEffect, useCallback, lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import AnimatedPage from "./shared/components/AnimatedPage";
import LoginScreen from "./shared/components/LoginScreen";
import AdminDashboard from "./admin/AdminDashboard";
import CashierDashboard from "./cashier/CashierDashboard";
import CaptainApp from "./captain/CaptainApp";
import CaptainEdgeLogin from "./captain/CaptainEdgeLogin";
import { installCaptainCloudGuard } from "./services/captainEdgeOnly";
import UserMenuApp from "./user-menu/UserMenuApp";
import RepresentativeMenuLanding from "./user-menu/RepresentativeMenuLanding";
import PrintStation from "./print-station/PrintStation";
import OnboardingWizard from "./onboarding/OnboardingWizard";
import EdgeSetupScreen from "./onboarding/EdgeSetupScreen";
import { isEdgeReady } from "./services/edgeReadiness";
import SyncStatusIndicator from "./shared/components/SyncStatusIndicator";
import AppUpdateBanner from "./shared/components/AppUpdateBanner";
import DesktopUpdateBanner from "./shared/components/DesktopUpdateBanner";
import ForgotPasswordPage from "./pages/ForgotPasswordPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import ArchivesPage from "./pages/ArchivesPage";
import PrivacyPolicyPage from "./pages/PrivacyPolicyPage";
import TermsPage from "./pages/TermsPage";
import SupportPage from "./pages/SupportPage";
const StoreStockPortal = lazy(() => import("./store-stock/StoreStockPortal")); // standalone /store portal
const T1Portal = lazy(() => import("./t1-portal/T1Portal")); // standalone /t1 portal (Head Accountant daily report)
const GoogleReviewPage = lazy(() => import("./review/GoogleReviewPage")); // public /review/:slug (Google review QR)
// Landing page is code-split: it carries GSAP, Lenis and three.js, which no portal needs.
const PortalSelection = lazy(() => import("./shared/components/PortalSelection"));
const TableQRCodes = lazy(() => import("./admin/TableQRCodes"));
const CaptainReportCard = lazy(() => import("./admin/CaptainReportCard"));
const CaptainsGroupReport = lazy(() => import("./admin/CaptainsGroupReport"));
import { AuthProvider, useAuth } from "./context/AuthContext";
import { SyncStatusProvider } from "./context/SyncStatusContext";
import { ChefHat, Zap, Clock, ArrowLeft } from "lucide-react";
import { fetchOrders, updateOrderStatus } from "./services/orderApi";
import { isEdgeAvailable, edgeFetch } from "./services/edgeHealth";
import { getSocket } from "./hooks/useSocket";
import { ErrorBoundary } from "./shared/components/ErrorBoundary";
import LottieLoader from "./shared/components/LottieLoader";
import NoInternetScreen from "./shared/components/NoInternetScreen";
import NotFoundPage from "./pages/NotFoundPage";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
import { purgeLegacyCaches } from "./utils/cacheKeys";

// Captain screens never call the cloud (inactive on every other route).
installCaptainCloudGuard();

function isTokenValid(token) {
  if (!token) return false;
  if (token.startsWith('edge-local-')) return true;
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    // Keep expired but structurally valid JWTs long enough for apiFetch to
    // refresh them instead of redirecting the user before the request runs.
    return true;
  } catch {
    return false;
  }
}


// ─── Live Kitchen Display System ──────────────────────────────────────────────
const KitchenView = () => {
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [, setTick] = useState(0); // force re-render every minute for elapsed times
  const [now, setNow] = useState(() => Date.now()); // stable clock updated by tick interval

  // Fetch all active (non-paid) orders from the backend
  const loadOrders = useCallback(async () => {
    try {
      const data = await fetchOrders({ status: "ACTIVE" });
      setOrders(Array.isArray(data) ? data : data?.orders ?? []);
    } catch (err) {
      console.warn("[KDS] fetchOrders failed:", err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrders();

    // Re-tick every 60 s so elapsed timers update visually
    const tick = setInterval(() => {
      setTick((n) => n + 1);
      setNow(Date.now());
    }, 60_000);

    // Socket subscriptions for real-time updates
    let socket;
    try {
      socket = getSocket();
      const onOrderCreated = () => loadOrders();
      const onTableUpdated = () => loadOrders();
      socket.on("order:created", onOrderCreated);
      socket.on("table:updated", onTableUpdated);
      return () => {
        clearInterval(tick);
        socket.off("order:created", onOrderCreated);
        socket.off("table:updated", onTableUpdated);
      };
    } catch {
      return () => clearInterval(tick);
    }
  }, [loadOrders]);

  const markReady = async (orderId) => {
    try {
      await updateOrderStatus(orderId, "READY");
      setOrders((prev) => prev.filter((o) => o.id !== orderId));
    } catch (err) {
      console.error("[KDS] markReady failed:", err.message);
    }
  };

  const elapsedMin = (createdAt) => {
    if (!createdAt) return 0;
    return Math.floor((now - new Date(createdAt).getTime()) / 60_000);
  };

  const formatElapsed = (min) => {
    if (min < 60) return `${min}m`;
    return `${Math.floor(min / 60)}h ${min % 60}m`;
  };

  return (
    <div className="min-h-screen bg-[#1A1A1A] text-white p-8 font-sans">
      <div className="flex justify-between items-center mb-10">
        <div className="flex items-center gap-4">
          <button
            onClick={() => navigate("/")}
            className="p-3 bg-white/5 border border-white/10 rounded-2xl hover:bg-white/10 transition-all text-white/40 hover:text-white"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="flex items-center gap-3">
            <ChefHat size={32} className="text-[#E53935]" />
            <h1 className="text-3xl font-black uppercase tracking-tighter">
              Kitchen Display System
            </h1>
          </div>
        </div>
        <div className="text-right">
          <p className="text-sm font-black text-white/40 uppercase tracking-widest mb-1">
            Live Feed • {orders.length} Active
          </p>
          <div className="flex items-center gap-2 justify-end">
            <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
            <p className="text-sm font-black tabular-nums">
              {new Date(now).toLocaleTimeString()}
            </p>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-64 text-white/40 text-xl font-bold">
          Loading orders…
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-64 gap-4 text-white/30">
          <Zap size={48} />
          <p className="text-2xl font-black uppercase tracking-widest">All Clear</p>
          <p className="text-sm font-bold">No active orders right now</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          {orders.map((order) => {
            const mins = elapsedMin(order.createdAt);
            const isUrgent = mins >= 10;
            const tableLabel = order.tableNumber
              ? `T${order.tableNumber}`
              : order.table?.number
              ? `T${order.table.number}`
              : "—";
            const itemList = (order.items || []).map(
              (i) => `${i.name || i.menuItemId} x${i.quantity}`
            );

            return (
              <div
                key={order.id}
                className={`p-8 rounded-[40px] border-2 transition-all ${
                  isUrgent
                    ? "bg-[#E53935]/10 border-[#E53935]"
                    : "bg-white/5 border-white/10"
                }`}
              >
                <div className="flex justify-between items-start mb-6">
                  <div>
                    <h3 className="text-4xl font-black mb-1">{tableLabel}</h3>
                    <p className="text-[10px] font-black uppercase tracking-widest text-white/40">
                      ORDER #{String(order.id).slice(-4).toUpperCase()}
                    </p>
                  </div>
                  <div
                    className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest ${
                      isUrgent
                        ? "bg-[#E53935] text-white"
                        : "bg-white/10 text-white/60"
                    }`}
                  >
                    {isUrgent ? "Urgent" : order.status || "New"}
                  </div>
                </div>
                <div className="space-y-4 mb-8">
                  {itemList.length > 0 ? (
                    itemList.map((item) => (
                      <p key={item} className="text-lg font-bold text-white/90">
                        {item}
                      </p>
                    ))
                  ) : (
                    <p className="text-sm text-white/30">No item details</p>
                  )}
                </div>
                <div className="flex items-center justify-between pt-6 border-t border-white/10">
                  <div className="flex items-center gap-2 text-[#E53935] font-black text-xl">
                    <Clock size={20} />
                    {formatElapsed(mins)}
                  </div>
                  <button
                    onClick={() => markReady(order.id)}
                    className="px-6 py-3 bg-white text-black text-xs font-black uppercase tracking-widest rounded-2xl hover:bg-[#E53935] hover:text-white transition-all"
                  >
                    Mark Ready
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};


function ThemeInjector() {
  const { restaurant } = useAuth();

  useEffect(() => {
    if (restaurant?.themePrimary) {
      document.documentElement.style.setProperty('--color-primary', restaurant.themePrimary);
    }
    if (restaurant?.themeSecondary) {
      document.documentElement.style.setProperty('--color-secondary', restaurant.themeSecondary);
    }
    if (restaurant?.name) {
      document.title = `${restaurant.name} | Softshape`;
    } else {
      document.title = 'Softshape';
    }
  }, [restaurant]);

  return null;
}

// Root Component
function App() {
  useEffect(() => {
    // Purge legacy un-scoped caches once on startup, before any data fetching,
    // so stale single-restaurant data never leaks across tenants.
    purgeLegacyCaches();
  }, []);

  return (
    <ErrorBoundary>
      <AuthProvider>
        <SyncStatusProvider>
        <BrowserRouter>
          <AppUpdateBanner />
          <DesktopUpdateBanner />
          <ThemeInjector />
          <AnimatedRoutes />
        </BrowserRouter>
        </SyncStatusProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

function AnimatedRoutes() {
  const location = useLocation();
  return (
    <AnimatePresence mode="wait">
      <Routes location={location} key={location.pathname.split('/').slice(0, 3).join('/')}>
        <Route path="/" element={<AnimatedPage><PortalSelectionWrapper /></AnimatedPage>} />
        {/* QuickOnboarding (4-step offline) is deprecated — redirect to the 13-step web wizard */}
        <Route path="/onboarding" element={<Navigate to="/onboarding/legacy" replace />} />
        <Route path="/onboarding/legacy" element={<AnimatedPage><OnboardingWizard /></AnimatedPage>} />
        <Route path="/edge-setup" element={<AnimatedPage><EdgeSetupScreen /></AnimatedPage>} />
        <Route path="/archives" element={<AnimatedPage><ArchivesPage /></AnimatedPage>} />
        <Route path="/privacy" element={<AnimatedPage><PrivacyPolicyPage /></AnimatedPage>} />
        <Route path="/terms" element={<AnimatedPage><TermsPage /></AnimatedPage>} />
        <Route path="/support" element={<AnimatedPage><SupportPage /></AnimatedPage>} />
        <Route path="/forgot-password" element={<AnimatedPage><ForgotPasswordPage /></AnimatedPage>} />
        <Route path="/reset-password" element={<AnimatedPage><ResetPasswordPage /></AnimatedPage>} />
        <Route path="/admin" element={<AnimatedPage><AdminLoginWrapper /></AnimatedPage>} />
        <Route path="/admin/dashboard/*" element={<ErrorBoundary showAnimation><AnimatedPage><AdminOnlineGate><AdminDashboardWrapper /></AdminOnlineGate></AnimatedPage></ErrorBoundary>} />
        <Route path="/admin/qr-codes" element={<AnimatedPage><AdminOnlineGate><TableQRCodesWrapper /></AdminOnlineGate></AnimatedPage>} />
        <Route path="/admin/captain/:captainId/report" element={<ErrorBoundary showAnimation><AnimatedPage><AdminOnlineGate><CaptainReportCardWrapper /></AdminOnlineGate></AnimatedPage></ErrorBoundary>} />
        <Route path="/admin/captains/group-report" element={<ErrorBoundary showAnimation><AnimatedPage><AdminOnlineGate><CaptainsGroupReportWrapper /></AdminOnlineGate></AnimatedPage></ErrorBoundary>} />
        <Route path="/cashier" element={<AnimatedPage><CashierLoginWrapper /></AnimatedPage>} />
        <Route path="/cashier/dashboard" element={<ErrorBoundary><AnimatedPage><CashierDashboardWrapper /></AnimatedPage></ErrorBoundary>} />
        <Route path="/captain" element={<AnimatedPage><CaptainLoginWrapper /></AnimatedPage>} />
        <Route path="/captain/dashboard/*" element={<ErrorBoundary><AnimatedPage><CaptainAppWrapper /></AnimatedPage></ErrorBoundary>} />
        <Route path="/manager" element={<AnimatedPage><ManagerLoginWrapper /></AnimatedPage>} />
        <Route path="/manager/dashboard/*" element={<ErrorBoundary showAnimation><AnimatedPage><AdminOnlineGate><ManagerDashboardWrapper /></AdminOnlineGate></AnimatedPage></ErrorBoundary>} />
        <Route path="/kitchen" element={<ErrorBoundary><AnimatedPage><KitchenView /></AnimatedPage></ErrorBoundary>} />
        {/* Standalone Store Stock portal: Outlet ID only, not linked to any other portal */}
        <Route path="/store" element={<ErrorBoundary><Suspense fallback={<div className="h-screen"><LottieLoader /></div>}><StoreStockPortal /></Suspense></ErrorBoundary>} />
        <Route path="/store/:code" element={<ErrorBoundary><Suspense fallback={<div className="h-screen"><LottieLoader /></div>}><StoreStockPortal /></Suspense></ErrorBoundary>} />
        {/* Standalone T1 Task Portal: Head Accountant master daily report */}
        <Route path="/t1" element={<ErrorBoundary><Suspense fallback={<div className="h-screen"><LottieLoader /></div>}><T1Portal /></Suspense></ErrorBoundary>} />
        <Route path="/t1/:code" element={<ErrorBoundary><Suspense fallback={<div className="h-screen"><LottieLoader /></div>}><T1Portal /></Suspense></ErrorBoundary>} />
        <Route path="/print-station" element={<ErrorBoundary><AnimatedPage><PrintStation /></AnimatedPage></ErrorBoundary>} />
        <Route path="/user-menu/:slug/:tableId/:sig" element={<UserMenuApp />} />
        <Route path="/user-menu/:slug" element={<UserMenuApp />} />
        <Route path="/review/:slug" element={<ErrorBoundary><Suspense fallback={<div className="h-screen"><LottieLoader /></div>}><GoogleReviewPage /></Suspense></ErrorBoundary>} />
        <Route path="/user-menu/:slug/:tableId" element={<UserMenuApp />} />
        <Route path="/user-menu/rep/:slug/:entityId/:sig" element={<RepresentativeMenuLanding />} />
        <Route path="*" element={<AnimatedPage><CatchAllRoute /></AnimatedPage>} />
      </Routes>
    </AnimatePresence>
  );
}

// Renders the offline screen instead of admin content while the backend is
// unreachable. Auto-restores the page when connectivity returns.
function AdminOnlineGate({ children }) {
  const isOnline = useOnlineStatus();
  if (!isOnline) return <NoInternetScreen />;
  return children;
}

// Catch-all: cashier/captain keep the legacy redirect to portal selection;
// everything else gets the 404 page.
function CatchAllRoute() {
  const location = useLocation();
  if (location.pathname.startsWith('/cashier') || location.pathname.startsWith('/captain')) {
    return <Navigate to="/" replace />;
  }
  return <NotFoundPage />;
}

function PortalSelectionWrapper() {
  const navigate = useNavigate();
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const isNative = typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.();
      if (!isNative) return;
      try {
        const { App } = await import('@capacitor/app');
        const info = await App.getInfo();
        const role = info.id?.replace('ai.softshape.', '');
        if (cancelled || !role) return;
        setRedirecting(true);
        navigate(`/${role}`, { replace: true });
      } catch {
        // web or unknown — stay on portal selection
      }
    })();
    return () => { cancelled = true; };
  }, [navigate]);

  if (redirecting) {
    return (
      <div className="flex items-center justify-center h-screen">
        <span className="text-sm font-bold text-gray-400 animate-pulse">Loading…</span>
      </div>
    );
  }
  return (
    <Suspense fallback={<div className="min-h-screen" style={{ backgroundColor: '#0B0B0C' }} />}>
      <PortalSelection onSelect={(role) => navigate(`/${role}`)} />
    </Suspense>
  );
}

function AdminLoginWrapper() {
  const navigate = useNavigate();
  const { user, token } = useAuth();
  const isLoggedIn = user && token && isTokenValid(token) && ['ADMIN','OWNER'].includes(user.role);
  if (isLoggedIn) return <Navigate to="/admin/dashboard" replace />;
  return (
    <LoginScreen role="admin" onLogin={() => {}} onBack={() => navigate('/')} />
  );
}

function AdminDashboardWrapper() {
  const { user, token, logout } = useAuth();
  if (!(user && token && isTokenValid(token) && ['ADMIN','OWNER'].includes(user.role))) {
    logout();
    return <Navigate to="/admin" replace />;
  }
  const role = user?.role || 'admin';
  // Hard navigation (not SPA navigate): the draggable "Ask Spire" motion.button
  // inside AdminDashboard never completes its exit, which deadlocks the
  // AnimatePresence mode="wait" route transition and leaves a white screen.
  // Same pattern as captain-entry.jsx logout.
  return (
    <AdminDashboard role={role} onLogout={() => { logout(); window.location.href = '/admin'; }} />
  );
}

function TableQRCodesWrapper() {
  const { user, token } = useAuth();
  if (!(user && token && isTokenValid(token) && ['ADMIN','OWNER'].includes(user.role))) return <Navigate to="/admin" replace />;
  return <Suspense fallback={<div className="h-screen"><LottieLoader /></div>}><TableQRCodes /></Suspense>;
}

function CaptainReportCardWrapper() {
  const { user, token } = useAuth();
  if (!(user && token && isTokenValid(token) && ['ADMIN','OWNER'].includes(user.role))) return <Navigate to="/admin" replace />;
  return <Suspense fallback={<div className="h-screen"><LottieLoader /></div>}><CaptainReportCard /></Suspense>;
}

function CaptainsGroupReportWrapper() {
  const { user, token } = useAuth();
  if (!(user && token && isTokenValid(token) && ['ADMIN','OWNER'].includes(user.role))) return <Navigate to="/admin" replace />;
  return <Suspense fallback={<div className="h-screen"><LottieLoader /></div>}><CaptainsGroupReport /></Suspense>;
}

function CashierLoginWrapper() {
  const navigate = useNavigate();
  const { user, token } = useAuth();
  const [edgeCheck, setEdgeCheck] = useState(null); // null = checking, true = registered, false = needs setup
  const [edgeRestaurantId, setEdgeRestaurantId] = useState(null);
  const isLoggedIn = user && token && isTokenValid(token) && ['CASHIER','OWNER','ADMIN'].includes(user.role);

  // Check edge server registration status on mount
  useEffect(() => {
    if (isLoggedIn) return; // logged-in users go straight to dashboard; skip edge check
    let cancelled = false;
    (async () => {
      try {
        const available = await isEdgeAvailable();
        if (cancelled || !available) { setEdgeCheck(false); return; }
        const status = await edgeFetch('/api/edge/status');
        if (cancelled) return;
        if (isEdgeReady(status)) {
          setEdgeCheck(true);
          if (status.restaurantId) setEdgeRestaurantId(status.restaurantId);
        } else {
          setEdgeCheck('setup');
        }
      } catch {
        if (!cancelled) setEdgeCheck(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isLoggedIn]);

  if (isLoggedIn) return <Navigate to="/cashier/dashboard" replace />;

  // If edge is available but not registered, redirect to setup
  if (edgeCheck === 'setup') {
    return <Navigate to="/edge-setup" replace />;
  }

  return (
    <LoginScreen
      role="cashier"
      onLogin={() => {}}
      onBack={() => navigate('/')}
      onEdgeSetup={() => navigate('/edge-setup')}
      edgeAvailable={edgeCheck === true}
      edgeRestaurantId={edgeRestaurantId}
    />
  );
}

function CashierDashboardWrapper() {
  const navigate = useNavigate();
  const { user, token, logout } = useAuth();
  if (!(user && token && isTokenValid(token) && ['CASHIER','OWNER','ADMIN'].includes(user.role))) {
    logout();
    return <Navigate to="/cashier" replace />;
  }
  return (
    <>
      <SyncStatusIndicator />
      <CashierDashboard onLogout={() => { logout(); navigate('/cashier'); }} />
    </>
  );
}

// Captains are edge-only: a session counts only when it came from the outlet's
// billing PC (edge PIN login). An older cloud session is sent back to login.
function isCaptainSession(user, token) {
  return !!(user && isTokenValid(token) && token.startsWith('edge-local-') && ['CAPTAIN', 'OWNER', 'ADMIN'].includes(user.role));
}

function CaptainLoginWrapper() {
  const navigate = useNavigate();
  const { user, token } = useAuth();

  if (isCaptainSession(user, token)) return <Navigate to="/captain/dashboard" replace />;

  return (
    <CaptainEdgeLogin
      onBack={() => {
        if (window.Capacitor?.isNativePlatform?.()) {
          import('@capacitor/app').then(({ App }) => App.exitApp());
        } else {
          navigate('/');
        }
      }}
    />
  );
}

function CaptainAppWrapper() {
  const navigate = useNavigate();
  const { user, token, logout } = useAuth();
  if (!isCaptainSession(user, token)) {
    logout();
    return <Navigate to="/captain" replace />;
  }
  return (
    <CaptainApp
      onLogout={() => { logout(); navigate('/captain'); }}
    />
  );
}

function ManagerLoginWrapper() {
  const navigate = useNavigate();
  const { user, token } = useAuth();
  const isLoggedIn = user && token && isTokenValid(token) && ['MANAGER'].includes(user.role);
  if (isLoggedIn) return <Navigate to="/manager/dashboard" replace />;
  return (
    <LoginScreen role="manager" onLogin={() => {}} onBack={() => navigate('/')} />
  );
}

function ManagerDashboardWrapper() {
  const { user, token, logout } = useAuth();
  if (!(user && token && isTokenValid(token) && ['MANAGER'].includes(user.role))) {
    logout();
    return <Navigate to="/manager" replace />;
  }
  return <AdminDashboard role="manager" basePath="/manager/dashboard" onLogout={() => { logout(); window.location.href = '/manager'; }} />;
}

export default App;
