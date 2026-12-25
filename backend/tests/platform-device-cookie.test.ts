import assert from "node:assert/strict";
import test from "node:test";
import type { Request, Response } from "express";
import { env } from "../src/shared/config/env.js";
import { protectSessionCookie, readSessionCookie } from "../src/shared/security/auth-protection.js";
import {
  clearPlatformTrustedDeviceCookie, createPlatformTrustedDeviceToken, parsePlatformTrustedDeviceCookie,
  PLATFORM_TRUSTED_DEVICE_COOKIE, setPlatformTrustedDeviceCookie
} from "../src/interfaces/http/utils/platform-trusted-device-cookies.js";

const capture = (raw: string, expiresAt: Date) => {
  const values: string[] = [];
  const res = {
    cookie(name: string, value: string, options: object) {
      assert.equal(name, PLATFORM_TRUSTED_DEVICE_COOKIE);
      assert.deepEqual(options, { httpOnly: true, secure: true, sameSite: "strict", path: "/platform-api", expires: expiresAt });
      values.push(value);
    },
    clearCookie(name: string, options: object) {
      assert.equal(name, PLATFORM_TRUSTED_DEVICE_COOKIE);
      assert.deepEqual(options, { httpOnly: true, secure: true, sameSite: "strict", path: "/platform-api" });
    }
  } as unknown as Response;
  setPlatformTrustedDeviceCookie(res, raw, expiresAt);
  clearPlatformTrustedDeviceCookie(res);
  assert.equal(values.length, 1);
  return values[0];
};

const parse = (value: string) => parsePlatformTrustedDeviceCookie(
  { headers: { cookie: PLATFORM_TRUSTED_DEVICE_COOKIE + "=" + value } } as Request
);

test("trusted device has its own protected Platform cookie and retains a stable database reference", t => {
  const original = { NODE_ENV: env.NODE_ENV, JWT_SECRET: env.JWT_SECRET, PLATFORM_JWT_SECRET: env.PLATFORM_JWT_SECRET };
  t.after(() => { Object.assign(env, original); });
  env.NODE_ENV = "production";
  const issued = createPlatformTrustedDeviceToken();
  const expected = { deviceId: issued.deviceId, tokenHash: issued.tokenHash };
  const expires = new Date(Date.now() + 60_000);
  const cookie = capture(issued.cookieValue, expires);
  assert.ok(cookie.startsWith("fc1.") && !cookie.includes(issued.cookieValue));
  assert.notEqual(cookie, capture(issued.cookieValue, expires));
  assert.deepEqual(parse(cookie), expected);
  assert.deepEqual(parse(issued.cookieValue), expected);
  assert.equal(parse(issued.cookieValue + ".extra"), null);
  assert.equal(parse(cookie + ".extra"), null);
  assert.equal(parse(cookie.slice(0, -4)), null);
  assert.equal(parse("%ZZ"), null);
  assert.equal(parse(protectSessionCookie("refresh-cookie", issued.cookieValue)), null);
  assert.equal(readSessionCookie("access-cookie", cookie), undefined);
  env.JWT_SECRET += "-changed";
  assert.deepEqual(parse(cookie), expected);
  env.PLATFORM_JWT_SECRET += "-changed";
  assert.equal(parse(cookie), null);
});
