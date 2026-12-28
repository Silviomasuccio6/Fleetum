import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";

// Use the real submit handler without a session, network or browser dependency.
// React saw only the initial email. Autofill subsequently updated the DOM.
function loginForm(search = "email=old@example.invalid") {
  const source = readFileSync(new URL("../src/features/auth/components/LoginCard.tsx", import.meta.url), "utf8")
    .replaceAll("import.meta.env", "({})");
  const { outputText } = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX
  } });
  const calls: unknown[] = [];
  const noop = () => {};
  const mocks = {
    useState: (initial: unknown) => [initial, noop], useRef: () => ({ current: null }),
    useMemo: (fn: () => unknown) => fn(), useNavigate: () => noop,
    useSearchParams: () => [new URLSearchParams(search)], KeyLogin: () => null,
    useAuthStore: () => noop, getApiBaseUrl: () => "/api", getPostLoginReturnTo: () => "/",
    AuthBackToWebsite: noop, Link: noop, getDemoHref: () => "/demo",
    authUseCases: { login: async (input: unknown) => { calls.push(input); return { requiresSecondFactor: true }; } }
  };
  const exports: any = {};
  runInNewContext(outputText, {
    exports, window: { setTimeout: noop },
    require: (id: string) => id === "react/jsx-runtime" ? jsx : mocks,
    FormData: class {
      constructor(private values: Record<string, string>) {}
      get(name: string) { return this.values[name]; }
    }
  });
  const nodes: any[] = [];
  function collect(node: any) {
    if (Array.isArray(node)) return node.forEach(collect);
    if (!node?.props) return;
    nodes.push(node);
    collect(node.props.children);
  }
  collect(exports.LoginCard());
  const form = nodes.find(node => node.type === "form");
  assert.equal(form.props.method, "post");
  for (const name of ["email", "password"]) {
    const field = nodes.find(node => node.props.id === "premium-login-" + name);
    assert.equal(field.props.name, name);
    assert.equal(field.props.value, undefined, "a re-render must not overwrite native autofill");
  }
  return {
    calls,
    passkey: nodes.find(node => node.type === mocks.KeyLogin).props,
    autocomplete: (name: string) => nodes.find(node => node.props.name === name).props.autoComplete,
    submit: (email: string, password: string) =>
      form.props.onSubmit({ preventDefault: noop, currentTarget: { email, password } })
  };
}

test("the ordinary email field offers native passkeys without adding a button", () => {
  for (const search of ["", "next=%2Fbooking", "passkey=0", "passkey=true"]) {
    const form = loginForm(search);
    assert.equal(form.passkey.manual, false);
    assert.equal(form.autocomplete("email"), "username webauthn");
    assert.equal(form.autocomplete("password"), "current-password");
  }
  assert.equal(loginForm("passkey=1").passkey.manual, true);
});

test("password and native selection cannot submit two simultaneous logins", async () => {
  const password = () => ({ requiresSecondFactor: true });
  const form = loginForm();
  let selections = 0;
  const select = async () => { selections++; return password(); };
  await Promise.all([form.submit("qa@example.invalid", "Synthetic-22!"), form.passkey.signIn(select)]);
  assert.equal(form.calls.length, 1);
  assert.equal(selections, 0);
  const second = loginForm();
  await Promise.all([second.passkey.signIn(select), second.submit("qa@example.invalid", "Synthetic-22!")]);
  assert.equal(second.calls.length, 0);
  assert.equal(selections, 1);
});

test("login submits the current DOM fields verbatim even without a change event", async () => {
  const { submit, calls } = loginForm();
  const email = "QA@example.invalid", password = " Sintètica-7! ";
  await submit(email, password);
  assert.equal(calls.length, 1);
  const submitted = calls[0] as { email: string; password: string };
  assert.ok(submitted.email === email && submitted.password === password);
});

test("login validates the actual fields before sending a request", async () => {
  const { submit, calls } = loginForm();
  await submit("invalid", "Synthetic-22!");
  await submit("qa@example.invalid", "");
  assert.equal(calls.length, 0);
});
