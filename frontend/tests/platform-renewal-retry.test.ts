import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// Exercise the page's actual click and submit callbacks. Only the API, effects
// and React state setters are replaced, so a lost response is deterministic.
function renewalDialog() {
  const page = new URL("../src/presentation/pages/platform/platform-admin-page.tsx", import.meta.url);
  const source = ts.createSourceFile(page.pathname, readFileSync(page, "utf8"), ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const handlers: Record<string, string> = {};
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === "runAction" && node.initializer) {
      handlers.submit = node.initializer.getText(source);
    }
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === "openConfirm" && node.initializer) {
      handlers.open = node.initializer.getText(source);
    }
    if (ts.isJsxElement(node) && node.children.some(child => ts.isJsxText(child) && child.text.trim() === "Conferma azione")) {
      for (const attr of node.openingElement.attributes.properties) {
        if (ts.isJsxAttribute(attr) && attr.name.getText(source) === "onClick" &&
            attr.initializer && ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
          handlers.click = attr.initializer.expression.getText(source);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert(handlers.click && handlers.submit && handlers.open);
  type State = { tenantId: string; action: string; renewalReference: string } | null;
  let state: State = { tenantId: "qa", action: "RENEW_30_DAYS", renewalReference: " QA-42 " };
  const requests: string[][] = [];
  const noop = () => {};
  const api = async (...args: string[]) => {
    requests.push(args);
    if (requests.length === 1) throw new Error("Risposta interrotta");
    return { updated: false, repeated: true };
  };
  const compile = (code: string, context: object) => vm.runInNewContext(
    ts.transpileModule("const callback = " + code + "; callback", {
      compilerOptions: { target: ts.ScriptTarget.ES2022 }
    }).outputText, context
  );
  const setConfirmState = (next: State | ((previous: State) => State)) => {
    state = typeof next === "function" ? next(state) : next;
  };
  const pendingRenewals = { current: new Map<string, string>() };
  const submit = compile(handlers.submit, {
    pendingRenewals,
    platformAdminUseCases: { quickAction: api }, operationLocks: { current: new Set<string>() },
    setPendingOperations: noop, setOperationError: noop, setRowLoading: noop, setRowFeedback: noop,
    setConfirmState, actionLabels: {}, handlePlatformAuthError: () => false,
    snackbar: { success: noop, error: noop }, load: async () => {}
  });
  const click = async () => {
    assert(state);
    let response: Promise<void> | undefined;
    compile(handlers.click, { confirmState: state, setConfirmState, runAction: (...args: string[]) => {
      response = submit(...args);
      return response;
    } })();
    assert(response);
    await response;
  };
  const open = compile(handlers.open, { pendingRenewals, setConfirmState, actionLabels: {}, runAction: submit });
  const reopen = (id = "qa", action = "RENEW_30_DAYS") => {
    setConfirmState(null);
    open({ id, name: "Synthetic company" }, action);
    return state?.renewalReference;
  };
  return { click, requests, reopen, current: () => state };
}

test("a lost renewal response keeps the order reference until the retry is acknowledged", async () => {
  const dialog = renewalDialog();
  await dialog.click();
  assert.equal(dialog.current()?.renewalReference.trim(), "QA-42");
  await dialog.click();
  assert.equal(dialog.current(), null);
  const expected = ["qa", "RENEW_30_DAYS", "QA-42"];
  assert.deepEqual(dialog.requests, [expected, expected]);
});

test("an unacknowledged renewal survives closing its dialog for the same company and duration only", async () => {
  const dialog = renewalDialog();
  await dialog.click();
  assert.equal(dialog.reopen("other"), "");
  assert.equal(dialog.reopen("qa", "RENEW_365_DAYS"), "");
  assert.equal(dialog.reopen("qa", "DEACTIVATE_TENANT"), undefined);
  assert.equal(dialog.reopen(), "QA-42");
  await dialog.click();
  assert.deepEqual(dialog.requests[1], dialog.requests[0]);
  assert.equal(dialog.reopen(), "");
});
