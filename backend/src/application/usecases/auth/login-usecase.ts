import type {Proof} from "../../services/account-access.js";
import bcrypt from "bcryptjs";
import { prisma } from "../../../infrastructure/database/prisma/client.js";
import { PrismaUserRepository } from "../../../infrastructure/repositories/prisma-user-repository.js";
import { AppError } from "../../../shared/errors/app-error.js";
import { LoginInput } from "../../dtos/auth-dto.js";
import { AuthSessionService } from "../../services/auth-session-service.js";
import { LicensePolicyService } from "../../services/license-policy-service.js";
import { TokenService } from "../../services/token-service.js";

export class LoginUseCase {
  constructor(
    private readonly userRepository: PrismaUserRepository,
    private readonly tokenService: TokenService,
    private readonly licensePolicyService: LicensePolicyService,
    private readonly authSessionService: AuthSessionService
  ) {}

  async execute(input: LoginInput, context?: { userAgent?: string; ipAddress?: string }) {
    const candidates = await prisma.user.findMany({
      where: { email: input.email, deletedAt: null },
      select: { id: true, passwordHash: true, status: true }
    });
    if (!candidates.length) throw new AppError("Credenziali non valide", 401, "UNAUTHORIZED");

    const matchingUsers: Array<{ id: string; passwordHash: string }> = [];
    for (const candidate of candidates) {
      const ok = await bcrypt.compare(input.password, candidate.passwordHash);
      if (ok) matchingUsers.push({ id: candidate.id, passwordHash: candidate.passwordHash });
    }

    if (matchingUsers.length === 0) throw new AppError("Credenziali non valide", 401, "UNAUTHORIZED");
    if (matchingUsers.length > 1) {
      throw new AppError(
        "Email associata a più tenant. Contatta supporto per unificare l'utenza.",
        409,
        "AMBIGUOUS_LOGIN"
      );
    }

    const matched = matchingUsers[0];
    const user = await this.userRepository.findById(matched.id);
    return this.issueSessionForUser(user?.id ?? "", context, matched.passwordHash);
  }

  async executeTrustedEmail(email: string, context?: { userAgent?: string; ipAddress?: string }) {
    const normalized = email.trim().toLowerCase();
    if (!normalized) throw new AppError("Email provider non valida", 400, "INVALID_SOCIAL_EMAIL");

    const candidates = await prisma.user.findMany({
      where: { email: normalized, deletedAt: null },
      select: { id: true }
    });

    if (candidates.length === 0) {
      throw new AppError("Nessun utente associato a questo account social. L’accesso è su invito. Richiedi informazioni sul sito Fleetum.", 404, "SOCIAL_USER_NOT_FOUND");
    }

    if (candidates.length > 1) {
      throw new AppError(
        "Email associata a più tenant. Accedi con email/password o contatta il supporto.",
        409,
        "AMBIGUOUS_LOGIN"
      );
    }

    return this.issueSessionForUser(candidates[0].id, context,undefined,{method:"SOCIAL"});
  }

  async completeFactor(userId:string,proof:Extract<Proof,{method:"PASSKEY"|"CODE"}>,context:{userAgent?:string;ipAddress?:string}){
    return this.issueSessionForUser(userId,context,undefined,proof);
  }

  private async issueSessionForUser(
    userId: string,
    context?: { userAgent?: string; ipAddress?: string },
    expectedPasswordHash?: string, proof: Proof={method:"PASSWORD"}
  ) {
    const user = await this.userRepository.findById(userId);
    if (!user) throw new AppError("Utente non trovato", 404, "NOT_FOUND");
    if (user.status !== "ACTIVE") throw new AppError("Utente non attivo", 403, "FORBIDDEN");
    const access = await this.licensePolicyService.evaluateAccess(user.tenantId);
    const canAuthenticateForBilling =
      access.reason === "LICENSE_PENDING" ||
      access.reason === "LICENSE_EXPIRED" ||
      access.reason === "LICENSE_PAST_DUE" ||
      access.reason === "LICENSE_SUSPENDED" ||
      access.reason === "LICENSE_CANCELED";
    if (access.blocked && !canAuthenticateForBilling) {
      if (access.reason === "TENANT_INACTIVE") throw new AppError("Tenant disattivato. Contatta l'amministratore.", 403, "TENANT_INACTIVE");
      if (access.reason === "LICENSE_SUSPENDED") throw new AppError("Licenza sospesa. Contatta il supporto.", 403, "LICENSE_SUSPENDED");
      throw new AppError("Licenza scaduta. Rinnova per continuare.", 402, "LICENSE_EXPIRED");
    }

    const session = await this.authSessionService.createSession({
      userId: user.id,
      tenantId: user.tenantId,
      roles: user.roles,
      permissions: user.permissions,
      userAgent: context?.userAgent,
      ipAddress: context?.ipAddress,
      expectedPasswordHash, proof
    });
    const token = this.tokenService.sign({
      userId: user.id,
      tenantId: user.tenantId,
      roles: user.roles,
      permissions: user.permissions,
      tokenType: "access",
      sessionId: session.sessionId
    });
    return { token, mustEnroll:session.mustEnroll, refreshToken: session.refreshToken, refreshExpiresAt: session.refreshExpiresAt, user };
  }
}
