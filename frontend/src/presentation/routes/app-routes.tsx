import {RecentIdentity} from "../../features/security/Center";
import { lazy, Suspense, useEffect, useLayoutEffect } from "react";
import { syncWorkspaceAppearance } from "../../infrastructure/theme/workspace-appearance";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { AppLayout } from "../components/layout/app-layout";
import { PageLoader } from "../components/ui/page-loader";
import { AcceptInvitePage } from "../pages/auth/accept-invite-page";
import { ForgotPasswordPage } from "../pages/auth/forgot-password-page";
import { LoginPage } from "../../features/auth";
import { ResetPasswordPage } from "../pages/auth/reset-password-page";
import { SocialAuthCallbackPage } from "../pages/auth/social-auth-callback-page";
import { SignupPage } from "../pages/auth/signup-page";
import { CookieConsentBanner } from "../components/privacy/cookie-consent-banner";
import { ProtectedRoute } from "./protected-route";
import { GlobalTextTranslator } from "../components/i18n/global-text-translator";
import { publicPrerenderRoutes } from "../../seo/public-prerender-routes";
import { getRequiredFeatureForAppPath } from "../../domain/policies/feature-visibility";
import { FeatureProtectedRoute } from "./feature-protected-route";
import { AppErrorBoundary } from "../components/errors/app-error-boundary";

const ContractSigningPage = lazy(() => import("../pages/contracts/contract-signing-page").then(m=>({default:m.ContractSigningPage})));
const DashboardPage = lazy(() => import("../pages/dashboard/dashboard-page").then((m) => ({ default: m.DashboardPage })));
const StoppagesListPage = lazy(() => import("../pages/stoppages/stoppages-list-page").then((m) => ({ default: m.StoppagesListPage })));
const StoppageDetailPage = lazy(() => import("../pages/stoppages/stoppage-detail-page").then((m) => ({ default: m.StoppageDetailPage })));
const StoppageFormPage = lazy(() => import("../pages/stoppages/stoppage-form-page").then((m) => ({ default: m.StoppageFormPage })));
const StoppagesKanbanPage = lazy(() => import("../pages/stoppages/stoppages-kanban-page").then((m) => ({ default: m.StoppagesKanbanPage })));
const StoppagesCalendarPage = lazy(() => import("../pages/stoppages/stoppages-calendar-page").then((m) => ({ default: m.StoppagesCalendarPage })));
const RentalBookingsPage = lazy(() => import("../pages/bookings/rental-bookings-page").then((m) => ({ default: m.RentalBookingsPage })));
const RentalContractsPage = lazy(() => import("../pages/contracts/rental-contracts-page").then((m) => ({ default: m.RentalContractsPage })));
const RentalPaymentsPage = lazy(() => import("../pages/rental-payments/rental-payments-page").then(m=>({default:m.RentalPaymentsPage})));
const RentalPricingPage = lazy(() => import("../pages/pricing/rental-pricing-page").then((m) => ({ default: m.RentalPricingPage })));
const SitesPage = lazy(() => import("../pages/sites/sites-page").then((m) => ({ default: m.SitesPage })));
const WorkshopsPage = lazy(() => import("../pages/workshops/workshops-page").then((m) => ({ default: m.WorkshopsPage })));
const VehiclesPage = lazy(() => import("../pages/vehicles/vehicles-page").then((m) => ({ default: m.VehiclesPage })));
const VehicleMaintenancesPage = lazy(() => import("../pages/maintenances/vehicle-maintenances-page").then((m) => ({ default: m.VehicleMaintenancesPage })));
const VehicleDeadlinesPage = lazy(() => import("../pages/deadlines/vehicle-deadlines-page").then((m) => ({ default: m.VehicleDeadlinesPage })));
const CustomersPage = lazy(() => import("../pages/customers/customers-page").then((m) => ({ default: m.CustomersPage })));
const UsersPage = lazy(() => import("../pages/users/users-page").then((m) => ({ default: m.UsersPage })));
const StatsPage = lazy(() => import("../pages/stats/stats-page").then((m) => ({ default: m.StatsPage })));
const ProfileSettingsPage = lazy(() => import("../pages/profile/profile-settings-page").then((m) => ({ default: m.ProfileSettingsPage })));
const CompanyProfilePage = lazy(() => import("../pages/profile/company-profile-page").then((m) => ({ default: m.CompanyProfilePage })));
const BillingActivationPage = lazy(() => import("../pages/billing/billing-activation-page").then((m) => ({ default: m.BillingActivationPage })));
const BillingSelfServicePage = lazy(() => import("../pages/billing/billing-self-service-page").then((m) => ({ default: m.BillingSelfServicePage })));
const BillingRecoveryPage = lazy(() => import("../pages/billing/billing-recovery-page").then((m) => ({ default: m.BillingRecoveryPage })));
const CompanyOnboardingPage = lazy(() => import("../pages/onboarding/company-onboarding-page").then((m) => ({ default: m.CompanyOnboardingPage })));

const withPageLoader = (element: JSX.Element) => <Suspense fallback={<PageLoader />}>{element}</Suspense>;

const withFeatureProtection = (pathname: string, element: JSX.Element) => {
  const feature = getRequiredFeatureForAppPath(pathname);
  return feature ? <FeatureProtectedRoute feature={feature}>{element}</FeatureProtectedRoute> : element;
};

const RouteErrorBoundary = ({ children }: { children: JSX.Element }) => {
  const location = useLocation();
  return (
    <AppErrorBoundary resetKey={`${location.pathname}${location.search}${location.hash}`} scope="route">
      {children}
    </AppErrorBoundary>
  );
};

const ContinueOnPublicSite = () => {
  const location = useLocation();

  useEffect(() => {
    // Public pages have a dedicated prerendered entry and must leave the app shell.
    window.location.replace(`${location.pathname}${location.search}${location.hash}`);
  }, [location.hash, location.pathname, location.search]);

  return <PageLoader />;
};

export const AppRoutes = () => {
  const { pathname } = useLocation();
  useLayoutEffect(() => { syncWorkspaceAppearance(pathname); }, [pathname]);
  return (
  <>
    <GlobalTextTranslator />
    <RouteErrorBoundary>
      <><RecentIdentity/>
      <Routes>
      <Route element={<><CookieConsentBanner inlineNotice={/^\/firma-contratto\/?$/i.test(pathname)} /><Outlet /></>}>
        <Route path="/firma-contratto" element={withPageLoader(<ContractSigningPage />)} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/accept-invite" element={<AcceptInvitePage />} />
        <Route path="/auth/social-callback" element={<SocialAuthCallbackPage />} />
      </Route>
      {publicPrerenderRoutes.map((path) => (
        <Route key={path} path={path} element={<ContinueOnPublicSite />} />
      ))}
      <Route element={<><Outlet /><CookieConsentBanner footer /></>}>
        <Route
          path="/activate"
          element={
            <ProtectedRoute>
              {withPageLoader(<BillingActivationPage />)}
            </ProtectedRoute>
          }
        />
        <Route
          path="/upgrade"
          element={
            <ProtectedRoute>
              {withPageLoader(<BillingSelfServicePage />)}
            </ProtectedRoute>
          }
        />
        <Route
          path="/billing/recovery"
          element={
            <ProtectedRoute>
              {withPageLoader(<BillingRecoveryPage />)}
            </ProtectedRoute>
          }
        />
        <Route
          path="/onboarding/azienda"
          element={
            <ProtectedRoute>
              {withPageLoader(<CompanyOnboardingPage />)}
            </ProtectedRoute>
          }
        />
      </Route>
      <Route
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route path="dashboard" element={withPageLoader(<DashboardPage />)} />
        <Route path="booking" element={withPageLoader(<RentalBookingsPage />)} />
        <Route path="rental-bookings/:bookingId" element={withPageLoader(<RentalBookingsPage />)} />
        <Route path="pagamenti-garanzie" element={withPageLoader(<RentalPaymentsPage />)} />
        <Route path="booking/contratti" element={withPageLoader(<RentalContractsPage />)} />
        <Route path="booking/listini" element={withPageLoader(<RentalPricingPage />)} />
        <Route path="fermi" element={withPageLoader(<StoppagesListPage />)} />
        <Route path="fermi/kanban" element={withPageLoader(<StoppagesKanbanPage />)} />
        <Route path="fermi/calendario" element={withPageLoader(<StoppagesCalendarPage />)} />
        <Route path="fermi/nuovo" element={withPageLoader(<StoppageFormPage />)} />
        <Route path="fermi/:id" element={withPageLoader(<StoppageDetailPage />)} />
        <Route path="fermi/:id/modifica" element={withPageLoader(<StoppageFormPage />)} />
        <Route path="anagrafiche/sedi" element={withPageLoader(<SitesPage />)} />
        <Route path="anagrafiche/officine" element={withPageLoader(<WorkshopsPage />)} />
        <Route path="anagrafiche/veicoli" element={withPageLoader(<VehiclesPage />)} />
        <Route path="anagrafiche/clienti" element={withPageLoader(<CustomersPage />)} />
        <Route path="anagrafiche/manutenzioni" element={withPageLoader(<VehicleMaintenancesPage />)} />
        <Route path="anagrafiche/scadenziario" element={withPageLoader(<VehicleDeadlinesPage />)} />
        <Route path="utenti" element={withPageLoader(<UsersPage />)} />
        <Route path="profilo" element={withPageLoader(<ProfileSettingsPage />)} />
        <Route path="profilo/azienda" element={withPageLoader(<CompanyProfilePage />)} />
        <Route path="statistiche" element={withFeatureProtection("/statistiche", withPageLoader(<StatsPage />))} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes></>
    </RouteErrorBoundary>
  </>
);
};
