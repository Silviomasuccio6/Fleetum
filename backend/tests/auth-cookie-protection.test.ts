import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import type { Request, Response, CookieOptions } from "express";
import jwt from "jsonwebtoken";
import { env } from "../src/shared/config/env.js";
import {
  ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, CSRF_COOKIE_NAME,
  getCookieValue, setAccessCookie, setRefreshCookie, setCsrfCookie
} from "../src/interfaces/http/utils/auth-cookies.js";

const read = (name: string, value: string) =>
  getCookieValue({ headers: { cookie: name + "=" + value } } as Request, name);
const record = () => {
  const values = new Map<string, { value: string; options: CookieOptions }>();
  const response = {
    cookie(name: string, value: string, options: CookieOptions) {
      values.set(name, { value, options });
    }
  } as Response;
  return { values, response };
};

test("tenant cookies protect both tokens, retain the QA expiry hint and preserve CSRF semantics", () => {
  const { values, response } = record();
  const exp = Math.floor(Date.now() / 1000) + 600;
  const token = jwt.sign({ sub: "synthetic", tenantId: "test", exp }, env.JWT_SECRET);
  const refresh = randomBytes(48).toString("hex");
  const until = new Date(Date.now() + 86400000).toISOString();
  const mode = env.NODE_ENV;
  try {
    env.NODE_ENV = "production";
    setAccessCookie(response, token);
    setRefreshCookie(response, refresh, until);
    setCsrfCookie(response, "csrf");
    for (const [name, raw] of [[ACCESS_COOKIE_NAME, token], [REFRESH_COOKIE_NAME, refresh]]) {
      const { value, options } = values.get(name)!;
      assert.ok(value.startsWith("fc1.") && !value.includes(raw));
      assert.ok(value.length < 4000);
      assert.equal(read(name, value), raw);
      assert.equal(read(name, raw), raw);
      assert.equal(options.secure, true);
      assert.equal(options.httpOnly, true);
      assert.equal(options.sameSite, "lax");
      assert.equal(options.path, "/");
      assert.deepEqual(JSON.parse(Buffer.from(value.split(".")[1], "base64url").toString()),
        name === ACCESS_COOKIE_NAME ? { exp } : {});
    }
    assert.equal(values.get(REFRESH_COOKIE_NAME)!.options.expires?.toISOString(), until);
    assert.equal(values.get(CSRF_COOKIE_NAME)!.value, "csrf");
    assert.equal(values.get(CSRF_COOKIE_NAME)!.options.httpOnly, false);
    const first = values.get(ACCESS_COOKIE_NAME)!.value;
    setAccessCookie(response, token);
    assert.ok(first !== values.get(ACCESS_COOKIE_NAME)!.value);
  } finally {
    env.NODE_ENV = mode;
  }
});

test("rejects altered cookies, wrong purposes, unknown versions and invalid encodings", () => {
  const { values, response } = record();
  setAccessCookie(response, jwt.sign({ sub: "synthetic" }, env.JWT_SECRET, { expiresIn: "10m" }));
  const cookie = values.get(ACCESS_COOKIE_NAME)!.value;
  const parts = cookie.split(".");
  for (const changed of [cookie + ".extra", cookie.slice(0, -3), "fc2." + parts.slice(1).join("."),
    [parts[0], "e30", ...parts.slice(2)].join("."), "%ZZ", "invalid", "fc1.e30.a.b"]) {
    assert.ok(read(ACCESS_COOKIE_NAME, changed) === undefined);
  }
  assert.ok(read(REFRESH_COOKIE_NAME, cookie) === undefined);
  const secret = env.JWT_SECRET;
  try {
    env.JWT_SECRET = randomBytes(32).toString("hex");
    assert.ok(read(ACCESS_COOKIE_NAME, cookie) === undefined);
  } finally {
    env.JWT_SECRET = secret;
  }
  assert.equal(read("unrelated", "hello%20world"), "hello world");
});
