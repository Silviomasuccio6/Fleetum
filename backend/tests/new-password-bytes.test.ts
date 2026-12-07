import assert from "node:assert/strict";
import test from "node:test";
import { acceptInviteSchema, changePasswordSchema, loginSchema, resetPasswordSchema, signupSchema } from "../src/interfaces/http/validators/auth-validators.js";
import { platformLoginSchema, platformPasswordResetConfirmSchema } from "../src/interfaces/http/validators/platform-admin-validators.js";
import { createUserSchema } from "../src/interfaces/http/validators/users-validators.js";
import { assertNewPasswordLength } from "../src/shared/security/new-password.js";

const fields = [signupSchema.shape.password, acceptInviteSchema.shape.password, changePasswordSchema.shape.newPassword,
  resetPasswordSchema.shape.newPassword, createUserSchema.shape.password,
  platformPasswordResetConfirmSchema.shape.newPassword, platformPasswordResetConfirmSchema.shape.confirmPassword];

for (const [label, password] of [
  ["ASCII", "A1!" + "p".repeat(69)],
  ["UTF-8", "A1!!" + "🙂".repeat(17)]
]) {
  test(`all new password fields enforce 72 UTF-8 bytes (${label})`, () => {
    assert.equal(Buffer.byteLength(password), 72);
    for (const field of fields) {
      assert.equal(field.safeParse(password).success, true);
      assert.equal(field.safeParse(password + "p").success, false);
    }
    assert.doesNotThrow(() => assertNewPasswordLength(password));
    assert.throws(() => assertNewPasswordLength(password + "p"), { code: "VALIDATION_ERROR" });
  });
}

test("login and current-password fields continue to accept existing longer passwords", () => {
  const legacy = "Existing!1" + "é".repeat(45);
  for (const field of [loginSchema.shape.password, platformLoginSchema.shape.password, changePasswordSchema.shape.currentPassword]) {
    assert.equal(field.parse(legacy), legacy);
  }
  assert.equal(acceptInviteSchema.shape.password.safeParse("weak").success, false);
  assert.equal(platformPasswordResetConfirmSchema.shape.newPassword.safeParse("123456789012345").success, false);
  assert.equal(platformPasswordResetConfirmSchema.safeParse({ resetToken: "x".repeat(40),
    newPassword: "A1!".repeat(8), confirmPassword: "B1!".repeat(8) }).success, false);
});
