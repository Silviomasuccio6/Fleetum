import {SecondStep} from "../../../application/services/account-access.js";
import {saveSecond} from "../utils/factor-cookie.js";
import { Request, Response } from "express";
import { z } from "zod";
import { AcceptInviteUseCase } from "../../../application/usecases/auth/accept-invite-usecase.js";
import { LoginUseCase } from "../../../application/usecases/auth/login-usecase.js";
import { ManageProfileUseCase } from "../../../application/usecases/auth/manage-profile-usecase.js";
import { RequestPasswordResetUseCase } from "../../../application/usecases/auth/request-password-reset-usecase.js";
import { ResetPasswordUseCase } from "../../../application/usecases/auth/reset-password-usecase.js";
import { AuthSessionService } from "../../../application/services/auth-session-service.js";
import { AuthThreatDetectionService } from "../../../application/services/auth-threat-detection-service.js";
import { LicensePolicyService } from "../../../application/services/license-policy-service.js";
import { SocialOAuthService } from "../../../application/services/social-oauth-service.js";
import { PrivacyNoticeService } from "../../../application/services/privacy-notice-service.js";
import { env } from "../../../shared/config/env.js";
import { AppError } from "../../../shared/errors/app-error.js";
import {
  REFRESH_COOKIE_NAME,
  clearAuthCookies,
  clearOAuthCorrelationCookie,
  getCookieValue,
  getOAuthCorrelationCookie,
  issueCsrfToken,
  setAccessCookie,
  setCsrfCookie,
  setOAuthCorrelationCookie,
  setRefreshCookie
} from "../utils/auth-cookies.js";
import {
  acceptInviteSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  updateProfileSchema
} from "../validators/auth-validators.js";

const invitationRequired = () => new AppError(
  "Accesso solo su invito. Richiedi informazioni sul sito Fleetum.", 403, "INVITATION_REQUIRED"
);

export class AuthController {
  constructor(
    private readonly loginUseCase: LoginUseCase,
    private readonly requestPasswordResetUseCase: RequestPasswordResetUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    private readonly acceptInviteUseCase: AcceptInviteUseCase,
    private readonly manageProfileUseCase: ManageProfileUseCase,
    private readonly licensePolicyService: LicensePolicyService,
    private readonly authSessionService: AuthSessionService,
    private readonly authThreatDetectionService: AuthThreatDetectionService,
    private readonly socialOAuthService: SocialOAuthService,
    private readonly privacyNoticeService: PrivacyNoticeService
  ) {}

  // Old tabs and API clients must get the same answer regardless of the account.
  signup = async () => {
    throw invitationRequired();
  };

  login = async (req: Request, res: Response) => {
    const input = loginSchema.parse(req.body);
    await this.authThreatDetectionService.assertAllowed(req.ip, input.email);
    try {
      const result = await this.loginUseCase.execute(input, {
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"]
      });
      const csrfToken = issueCsrfToken();
      setAccessCookie(res, result.token);
      setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
      setCsrfCookie(res, csrfToken);
      await this.authThreatDetectionService.onSuccess(req.ip, input.email);
      res.json({
        ...(result.mustEnroll?{mustEnroll:true}:{}),refreshExpiresAt: result.refreshExpiresAt,
        user: result.user,
        csrfToken
      });
    } catch (error) {
      if(error instanceof SecondStep){
        saveSecond(res,error.ticket);
        res.setHeader("Cache-Control","no-store");
        res.status(202).json({requiresSecondFactor:true});
        return;
      }
      await this.authThreatDetectionService.onFailure(req.ip, input.email);
      throw error;
    }
  };

  googleAuthStart = async (req: Request, res: Response) => {
    try {
      this.requireLoginIntent(req);
      const flow = await this.socialOAuthService.createState("google", "login", this.parseSafeReturnTo(req));
      const authorizationUrl = this.socialOAuthService.getAuthorizationUrl("google", flow.state, flow);
      setOAuthCorrelationCookie(res, "google", flow.state, flow.browserBinding, flow.expiresAt);
      res.redirect(authorizationUrl);
    } catch (error) {
      this.redirectOauthError(res, (error as Error).message);
    }
  };

  googleAuthCallback = async (req: Request, res: Response) => {
    await this.handleOAuthCallback("google", req, res);
  };

  appleAuthStart = async (req: Request, res: Response) => {
    try {
      this.requireLoginIntent(req);
      const flow = await this.socialOAuthService.createState("apple", "login", this.parseSafeReturnTo(req));
      const authorizationUrl = this.socialOAuthService.getAuthorizationUrl("apple", flow.state, flow);
      setOAuthCorrelationCookie(res, "apple", flow.state, flow.browserBinding, flow.expiresAt);
      res.redirect(authorizationUrl);
    } catch (error) {
      this.redirectOauthError(res, (error as Error).message);
    }
  };

  appleAuthCallback = async (req: Request, res: Response) => {
    await this.handleOAuthCallback("apple", req, res);
  };

  forgotPassword = async (req: Request, res: Response) => {
    const input = forgotPasswordSchema.parse(req.body);
    const result = await this.requestPasswordResetUseCase.execute(input.email);
    res.json(result);
  };

  resetPassword = async (req: Request, res: Response) => {
    const input = resetPasswordSchema.parse(req.body);
    const result = await this.resetPasswordUseCase.execute(input);
    res.json(result);
  };

  acceptInvite = async (req: Request, res: Response) => {
    const input = acceptInviteSchema.parse(req.body);
    const result = await this.acceptInviteUseCase.execute(input);
    res.json(result);
  };

  me = async (req: Request, res: Response) => {
    const result = await this.manageProfileUseCase.me(req.auth!.userId);
    res.json(result);
  };

  entitlements = async (req: Request, res: Response) => {
    const result = await this.licensePolicyService.getTenantEntitlements(req.auth!.tenantId);
    res.json({
      plan: result.plan,
      priceMonthly: result.priceMonthly,
      features: result.features,
      license: result.license
    });
  };

  privacyCurrent = async (req: Request, res: Response) => {
    const result = await this.privacyNoticeService.getCurrentForUser(req.auth?.tenantId, req.auth?.userId);
    res.json(result);
  };

  privacyAccept = async (req: Request, res: Response) => {
    const input = z
      .object({
        source: z.enum(["banner", "signup", "profile", "contract", "manual"]).optional().default("banner")
      })
      .optional()
      .parse(req.body);
    const result = await this.privacyNoticeService.accept({
      tenantId: req.auth!.tenantId,
      userId: req.auth!.userId,
      source: input?.source ?? "banner",
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"]
    });
    res.json(result);
  };

  updateProfile = async (req: Request, res: Response) => {
    const input = updateProfileSchema.parse(req.body);
    const result = await this.manageProfileUseCase.updateProfile(req.auth!.tenantId, req.auth!.userId, input);
    res.json(result);
  };

  changePassword = async (req: Request, res: Response) => {
    const input = changePasswordSchema.parse(req.body);
    const result = await this.manageProfileUseCase.changePassword(req.auth!.tenantId, req.auth!.userId, input);
    res.json(result);
  };

  licenseStatus = async (req: Request, res: Response) => {
    const result = await this.licensePolicyService.evaluateAccess(req.auth!.tenantId);
    res.json(result.license);
  };

  refresh = async (req: Request, res: Response) => {
    const payload = z
      .object({
        refreshToken: z.string().min(20).optional()
      })
      .optional()
      .parse(req.body);

    const refreshToken = payload?.refreshToken ?? getCookieValue(req, REFRESH_COOKIE_NAME);
    if (!refreshToken) {
      throw new AppError("Refresh token mancante", 401, "UNAUTHORIZED");
    }

    const refreshed = await this.authSessionService.refresh(refreshToken, req.headers["user-agent"], req.ip);
    const access = await this.licensePolicyService.evaluateAccess(refreshed.user.tenantId);
    const canAuthenticateForBilling =
      access.reason === "LICENSE_PENDING" ||
      access.reason === "LICENSE_EXPIRED" ||
      access.reason === "LICENSE_PAST_DUE" ||
      access.reason === "LICENSE_CANCELED";
    if (access.blocked && !canAuthenticateForBilling) {
      if (access.reason === "TENANT_INACTIVE") throw new AppError("Tenant disattivato. Contatta l'amministratore.", 403, "TENANT_INACTIVE");
      if (access.reason === "LICENSE_SUSPENDED") throw new AppError("Licenza sospesa. Contatta il supporto.", 403, "LICENSE_SUSPENDED");
      throw new AppError("Licenza scaduta. Rinnova per continuare.", 402, "LICENSE_EXPIRED");
    }
    const csrfToken = issueCsrfToken();
    setAccessCookie(res, refreshed.accessToken);
    setRefreshCookie(res, refreshed.refreshToken, refreshed.refreshExpiresAt);
    setCsrfCookie(res, csrfToken);
    res.json({
      refreshExpiresAt: refreshed.refreshExpiresAt,
      user: refreshed.user,
      csrfToken
    });
  };

  sessions = async (req: Request, res: Response) => {
    const data = await this.authSessionService.list(req.auth!.userId);
    res.json(data);
  };

  revokeSession = async (req: Request, res: Response) => {
    await this.authSessionService.revokeById(req.params.id, req.auth!.userId);
    res.json({ revoked: true });
  };

  revokeAllSessions = async (req: Request, res: Response) => {
    await this.authSessionService.revokeAll(req.auth!.userId);
    clearAuthCookies(res);
    res.json({ revoked: true });
  };

  logout = async (req: Request, res: Response) => {
    if (req.auth?.sessionId) {
      await this.authSessionService.revokeCurrent(req.auth.sessionId, req.auth.userId);
    }
    clearAuthCookies(res);
    res.json({ revoked: true });
  };

  private async handleOAuthCallback(provider: "google" | "apple", req: Request, res: Response) {
    try {
      const code = String(req.query.code ?? req.body?.code ?? "");
      const state = String(req.query.state ?? req.body?.state ?? "");
      const browserBinding = getOAuthCorrelationCookie(req, provider, state);
      clearOAuthCorrelationCookie(res, provider, state);
      const statePayload = await this.socialOAuthService.consumeState(provider, state, browserBinding);

      // Consume in-flight signups once, before exchanging a code or issuing cookies.
      if (statePayload.intent !== "login") throw invitationRequired();
      const providerError = req.query.error ? String(req.query.error) : req.body?.error ? String(req.body.error) : null;
      if (providerError) {
        throw new AppError(`Accesso ${provider} annullato: ${providerError}`, 400, "OAUTH_PROVIDER_DENIED");
      }

      const identity = await this.socialOAuthService.exchangeCode(provider, code, {
        codeVerifier: statePayload.codeVerifier,
        oidcNonce: statePayload.oidcNonce
      });
      if (!identity.emailVerified) {
        throw new AppError("Email social non verificata dal provider", 403, "SOCIAL_EMAIL_NOT_VERIFIED");
      }

      const context = {
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"]
      };

      const continuation = (step:string)=>{
        const url=new URL("/login",env.APP_URL);
        url.searchParams.set("step",step);
        if(statePayload.returnTo) url.searchParams.set("next",statePayload.returnTo);
        res.redirect(url.toString());
      };
      const session=await this.loginUseCase.executeTrustedEmail(identity.email,context).catch(e=>{
        if(!(e instanceof SecondStep)) throw e;
        saveSecond(res,e.ticket);
        continuation("factor");
        return null;
      });
      if(!session) return;
      const payload = new URLSearchParams();
      payload.set("refreshExpiresAt", session.refreshExpiresAt);
      payload.set("user", Buffer.from(JSON.stringify(session.user), "utf-8").toString("base64url"));
      if (statePayload.returnTo) payload.set("returnTo", statePayload.returnTo);
      const csrfToken = issueCsrfToken();
      setAccessCookie(res, session.token);
      setRefreshCookie(res, session.refreshToken, session.refreshExpiresAt);
      setCsrfCookie(res, csrfToken);
      if(session.mustEnroll){continuation("enroll");return;}
      const target = new URL(env.OAUTH_CALLBACK_URL);
      target.hash = payload.toString();
      res.redirect(target.toString());
    } catch (error) {
      this.redirectOauthError(res, (error as Error).message);
    }
  }


  private requireLoginIntent(req: Request) {
    const intent = req.query.intent;
    if (intent !== undefined && (typeof intent !== "string" || intent.toLowerCase() !== "login")) {
      throw invitationRequired();
    }
  }

  private parseSafeReturnTo(req: Request) {
    const rawReturnTo = String(req.query.returnTo ?? req.query.next ?? "").trim();
    if (!rawReturnTo || !rawReturnTo.startsWith("/") || rawReturnTo.startsWith("//")) return undefined;
    try {
      const parsed = new URL(rawReturnTo, env.APP_URL);
      const allowedOrigin = new URL(env.APP_URL).origin;
      if (parsed.origin !== allowedOrigin) return undefined;
      const safePath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      if (!safePath.startsWith("/") || safePath.startsWith("//")) return undefined;
      return safePath.slice(0, 240);
    } catch {
      return undefined;
    }
  }

  private redirectOauthError(res: Response, message: string) {
    const payload = new URLSearchParams();
    payload.set("error", message || "Accesso social non riuscito");
    const target = new URL(env.OAUTH_CALLBACK_URL);
    target.hash = payload.toString();
    res.redirect(target.toString());
  }
}
