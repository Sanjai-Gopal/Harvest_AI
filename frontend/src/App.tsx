import { Component, lazy, Suspense, type ComponentType, type ErrorInfo, type ReactNode } from "react";
import { Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Protected from "./components/Protected";
import { BUYER_ROLES, SELLER_ROLES } from "./types";

function lazyWithRetry<T extends ComponentType<any>>(importer: () => Promise<{ default: T }>) {
  return lazy(async () => {
    const key = "harvestai_chunk_reloaded";
    try {
      const mod = await importer();
      sessionStorage.removeItem(key);
      return mod;
    } catch (err) {
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1");
        window.location.reload();
        return new Promise<{ default: T }>(() => undefined);
      }
      throw err;
    }
  });
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Prevent silent blank screen on unexpected runtime or chunk errors.
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[60vh] items-center justify-center px-4">
          <div className="max-w-md rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm">
            <h2 className="text-lg font-bold text-forest-950">Something went wrong loading this view</h2>
            <p className="mt-2 text-sm text-stone-600">
              A new update may have been deployed or a temporary loading error occurred.
            </p>
            <button
              type="button"
              onClick={() => {
                sessionStorage.removeItem("harvestai_chunk_reloaded");
                window.location.reload();
              }}
              className="btn-primary mt-4"
            >
              Reload page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const AdminDashboard = lazyWithRetry(() => import("./pages/AdminDashboard"));
const BuyerDashboard = lazyWithRetry(() => import("./pages/BuyerDashboard"));
const FarmerDashboard = lazyWithRetry(() => import("./pages/FarmerDashboard"));
const HomePage = lazyWithRetry(() => import("./pages/HomePage"));
const IntelligencePage = lazyWithRetry(() => import("./pages/IntelligencePage"));
const ElevenLabsStudioPage = lazyWithRetry(() => import("./pages/ElevenLabsStudioPage"));
const ListingDetailPage = lazyWithRetry(() => import("./pages/ListingDetailPage"));
const LoginPage = lazyWithRetry(() => import("./pages/LoginPage"));
const MarketplacePage = lazyWithRetry(() => import("./pages/MarketplacePage"));
const MatchesPage = lazyWithRetry(() => import("./pages/MatchesPage"));
const NewListingPage = lazyWithRetry(() => import("./pages/NewListingPage"));
const NotFoundPage = lazyWithRetry(() => import("./pages/NotFoundPage"));
const NotificationsPage = lazyWithRetry(() => import("./pages/NotificationsPage"));
const RegisterPage = lazyWithRetry(() => import("./pages/RegisterPage"));
const StoragePage = lazyWithRetry(() => import("./pages/StoragePage"));
const StorageProviderDashboard = lazyWithRetry(() => import("./pages/StorageProviderDashboard"));
const SurplusPage = lazyWithRetry(() => import("./pages/SurplusPage"));
const TransportPage = lazyWithRetry(() => import("./pages/TransportPage"));
const TransportProviderDashboard = lazyWithRetry(() => import("./pages/TransportProviderDashboard"));

const CropRecommendationPage = lazyWithRetry(() => import("./pages/AgronomyToolsPage").then((m) => ({ default: m.CropRecommendationPage })));
const SpoilageGuardPage = lazyWithRetry(() => import("./pages/AgronomyToolsPage").then((m) => ({ default: m.SpoilageGuardPage })));
const ProfitCalculatorPage = lazyWithRetry(() => import("./pages/AgronomyToolsPage").then((m) => ({ default: m.ProfitCalculatorPage })));
const NPKAdvisorPage = lazyWithRetry(() => import("./pages/AgronomyToolsPage").then((m) => ({ default: m.NPKAdvisorPage })));
const GovtSchemesPage = lazyWithRetry(() => import("./pages/AgronomyToolsPage").then((m) => ({ default: m.GovtSchemesPage })));

const AboutPage = lazyWithRetry(() => import("./pages/PublicInfoPages").then((m) => ({ default: m.AboutPage })));
const HowItWorksPage = lazyWithRetry(() => import("./pages/PublicInfoPages").then((m) => ({ default: m.HowItWorksPage })));
const FeaturesPage = lazyWithRetry(() => import("./pages/PublicInfoPages").then((m) => ({ default: m.FeaturesPage })));
const PricingPage = lazyWithRetry(() => import("./pages/PublicInfoPages").then((m) => ({ default: m.PricingPage })));
const ContactPage = lazyWithRetry(() => import("./pages/PublicInfoPages").then((m) => ({ default: m.ContactPage })));
const ForgotPasswordPage = lazyWithRetry(() => import("./pages/PublicInfoPages").then((m) => ({ default: m.ForgotPasswordPage })));
const VerifyProfilePage = lazyWithRetry(() => import("./pages/PublicInfoPages").then((m) => ({ default: m.VerifyProfilePage })));

const TRADE_ROLES = [...SELLER_ROLES, ...BUYER_ROLES, "admin"];

export default function App() {
  return (
    <AppErrorBoundary>
      <Suspense fallback={<div className="p-8 text-sm text-stone-500">Loading…</div>}>
        <Routes>
        <Route element={<Layout />}>
          {/* Public & Info Pages */}
          <Route path="/" element={<HomePage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/features" element={<FeaturesPage />} />
          <Route path="/marketplace-preview" element={<MarketplacePage />} />
          <Route path="/pricing" element={<PricingPage />} />
          <Route path="/contact" element={<ContactPage />} />

          {/* Authentication */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/register/farmer" element={<RegisterPage />} />
          <Route path="/register/buyer" element={<RegisterPage />} />
          <Route path="/register/organization" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/verify-profile" element={<Protected><VerifyProfilePage /></Protected>} />

          {/* Marketplace & Buyer */}
          <Route path="/marketplace" element={<MarketplacePage />} />
          <Route path="/marketplace/:id" element={<ListingDetailPage />} />
          <Route path="/buyer" element={<Protected roles={BUYER_ROLES}><BuyerDashboard /></Protected>} />
          <Route path="/buyer/dashboard" element={<Protected roles={BUYER_ROLES}><BuyerDashboard /></Protected>} />
          <Route path="/buyer/browse" element={<Protected roles={BUYER_ROLES}><MarketplacePage /></Protected>} />
          <Route path="/buyer/search" element={<Protected roles={BUYER_ROLES}><MarketplacePage /></Protected>} />
          <Route path="/buyer/products/:id" element={<Protected roles={BUYER_ROLES}><ListingDetailPage /></Protected>} />
          <Route path="/buyer/requests" element={<Protected roles={BUYER_ROLES}><BuyerDashboard /></Protected>} />
          <Route path="/buyer/orders" element={<Protected roles={BUYER_ROLES}><BuyerDashboard /></Protected>} />

          {/* Farmer */}
          <Route path="/farmer" element={<Protected roles={SELLER_ROLES}><FarmerDashboard /></Protected>} />
          <Route path="/farmer/dashboard" element={<Protected roles={SELLER_ROLES}><FarmerDashboard /></Protected>} />
          <Route path="/farmer/listings/new" element={<Protected roles={SELLER_ROLES}><NewListingPage /></Protected>} />
          <Route path="/farmer/add-listing" element={<Protected roles={SELLER_ROLES}><NewListingPage /></Protected>} />
          <Route path="/farmer/listings" element={<Protected roles={SELLER_ROLES}><FarmerDashboard /></Protected>} />
          <Route path="/farmer/stock" element={<Protected roles={SELLER_ROLES}><FarmerDashboard /></Protected>} />
          <Route path="/farmer/requests" element={<Protected roles={SELLER_ROLES}><FarmerDashboard /></Protected>} />
          <Route path="/farmer/orders" element={<Protected roles={SELLER_ROLES}><FarmerDashboard /></Protected>} />
          <Route path="/farmer/listings/:id/matches" element={<Protected roles={SELLER_ROLES}><MatchesPage /></Protected>} />

          {/* AI & Agronomy Intelligence */}
          <Route path="/intelligence" element={<Protected roles={TRADE_ROLES}><IntelligencePage /></Protected>} />
          <Route path="/ai/assistant" element={<Protected><IntelligencePage /></Protected>} />
          <Route path="/ai/price-intelligence" element={<Protected roles={TRADE_ROLES}><IntelligencePage /></Protected>} />
          <Route path="/ai/price-comparison" element={<Protected roles={TRADE_ROLES}><IntelligencePage /></Protected>} />
          <Route path="/ai/price-forecast" element={<Protected roles={TRADE_ROLES}><IntelligencePage /></Protected>} />
          <Route path="/ai/demand-forecast" element={<Protected roles={TRADE_ROLES}><IntelligencePage /></Protected>} />
          <Route path="/ai/buyer-matching" element={<Protected roles={SELLER_ROLES}><MatchesPage /></Protected>} />
          <Route path="/ai/crop-recommendation" element={<Protected roles={SELLER_ROLES}><CropRecommendationPage /></Protected>} />
          <Route path="/ai/crop-health" element={<Protected roles={[...SELLER_ROLES, "storage_provider"]}><SpoilageGuardPage /></Protected>} />
          <Route path="/ai/profit-calculator" element={<Protected roles={SELLER_ROLES}><ProfitCalculatorPage /></Protected>} />
          <Route path="/ai/npk-advisor" element={<Protected roles={SELLER_ROLES}><NPKAdvisorPage /></Protected>} />
          <Route path="/ai/govt-schemes" element={<Protected roles={SELLER_ROLES}><GovtSchemesPage /></Protected>} />
          <Route path="/elevenlabs" element={<Protected><ElevenLabsStudioPage /></Protected>} />

          {/* Surplus */}
          <Route path="/surplus" element={<SurplusPage />} />
          <Route path="/surplus/dashboard" element={<Protected roles={TRADE_ROLES}><SurplusPage /></Protected>} />
          <Route path="/surplus/create" element={<Protected roles={SELLER_ROLES}><SurplusPage /></Protected>} />
          <Route path="/surplus/nearby" element={<Protected roles={[...BUYER_ROLES, "fpo_admin", "admin"]}><SurplusPage /></Protected>} />
          <Route path="/surplus/urgent" element={<Protected roles={[...BUYER_ROLES, "fpo_admin", "admin"]}><SurplusPage /></Protected>} />

          {/* Storage & Transport */}
          <Route path="/storage" element={<StoragePage />} />
          <Route path="/storage/find" element={<StoragePage />} />
          <Route path="/storage/book" element={<Protected roles={[...SELLER_ROLES, ...BUYER_ROLES]}><StoragePage /></Protected>} />
          <Route path="/storage/provider" element={<Protected roles={["storage_provider"]}><StorageProviderDashboard /></Protected>} />
          <Route path="/storage/dashboard" element={<Protected roles={["storage_provider"]}><StorageProviderDashboard /></Protected>} />

          <Route path="/transport" element={<TransportPage />} />
          <Route path="/transport/book" element={<Protected roles={[...SELLER_ROLES, ...BUYER_ROLES, "transport_provider"]}><TransportPage /></Protected>} />
          <Route path="/transport/provider" element={<Protected roles={["transport_provider"]}><TransportProviderDashboard /></Protected>} />
          <Route path="/transport/dashboard" element={<Protected roles={["transport_provider"]}><TransportProviderDashboard /></Protected>} />

          {/* Notifications & Admin */}
          <Route path="/notifications" element={<Protected><NotificationsPage /></Protected>} />
          <Route path="/admin" element={<Protected roles={["admin"]}><AdminDashboard /></Protected>} />
          <Route path="/admin/analytics" element={<Protected roles={["admin"]}><AdminDashboard /></Protected>} />

          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      </Suspense>
    </AppErrorBoundary>
  );
}
