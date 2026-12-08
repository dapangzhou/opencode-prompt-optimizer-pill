import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedOrigin, isClientAuthorized, isTrustedAppOrigin } from "../lib/security.mjs";

test("isAllowedOrigin allows absent, app-scheme, and loopback origins", () => {
  const allowed = [
    undefined,
    null,
    "",
    "null",
    "file://",
    "file:///C:/tmp/page.html",
    "app://opencode",
    "app://desktop/index.html",
    "oc://renderer",
    "oc://main",
    "oc-preview://renderer",
    "http://localhost",
    "http://localhost:32123",
    "https://localhost:443",
    "http://127.0.0.1",
    "http://127.0.0.1:32123",
    "https://127.0.0.1:8443",
    "http://[::1]:32123",
  ];
  for (const origin of allowed) {
    assert.equal(isAllowedOrigin(origin), true, `expected allowed: ${String(origin)}`);
  }
});

test("isAllowedOrigin rejects remote, lookalike, and malformed origins", () => {
  const rejected = [
    "https://evil.example",
    "http://evil.example:32123",
    "https://example.com",
    "http://localhost.evil.example",
    "https://127.0.0.1.evil.example",
    "https://127.0.0.1@evil.example",
    "http://evil.example#http://localhost",
    "ocx://renderer",
    "oc-previewx://renderer",
    "ftp://localhost",
    "ws://localhost:32123",
    "javascript:alert(1)",
    "data:text/html,hello",
    "not a url",
  ];
  for (const origin of rejected) {
    assert.equal(isAllowedOrigin(origin), false, `expected rejected: ${String(origin)}`);
  }
});

test("isTrustedAppOrigin only accepts the desktop renderer", () => {
  assert.equal(isTrustedAppOrigin("oc://renderer"), true);
  assert.equal(isTrustedAppOrigin("oc-preview://renderer"), true);
  assert.equal(isTrustedAppOrigin("oc://other"), false);
  assert.equal(isTrustedAppOrigin("https://evil.example"), false);
  assert.equal(isTrustedAppOrigin(undefined), false);
});

test("isClientAuthorized requires the exact client marker", () => {
  assert.equal(isClientAuthorized(undefined), false);
  assert.equal(isClientAuthorized(null), false);
  assert.equal(isClientAuthorized({}), false);
  assert.equal(isClientAuthorized({ "x-po-pill-client": "" }), false);
  assert.equal(isClientAuthorized({ "x-po-pill-client": "0" }), false);
  assert.equal(isClientAuthorized({ "x-po-pill-client": "true" }), false);
  assert.equal(isClientAuthorized({ "x-po-pill-client": "1, 1" }), false);
  assert.equal(isClientAuthorized({ "x-po-pill-client": "1" }), true);
});

test("isClientAuthorized enforces the optional token", () => {
  const headers = { "x-po-pill-client": "1" };
  assert.equal(isClientAuthorized(headers, ""), true);
  assert.equal(isClientAuthorized(headers, "secret"), false);
  assert.equal(isClientAuthorized({ ...headers, "x-po-pill-token": "wrong" }, "secret"), false);
  assert.equal(isClientAuthorized({ ...headers, "x-po-pill-token": "" }, "secret"), false);
  assert.equal(isClientAuthorized({ ...headers, "x-po-pill-token": "secret" }, "secret"), true);
});
