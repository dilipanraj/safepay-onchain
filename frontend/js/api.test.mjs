import assert from "node:assert/strict";
import test from "node:test";

import { ApiError, createApiClient } from "./api.js";

test("REST helpers send the documented paths, methods, and payloads", async () => {
  const calls = [];
  const api = createApiClient({
    baseUrl: "http://localhost:8000/",
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  });

  const sender = "0x1111111111111111111111111111111111111111";
  const recipient = "0x2222222222222222222222222222222222222222";
  const guardian = "0x3333333333333333333333333333333333333333";
  const riskBody = {
    sender_wallet: sender,
    recipient_wallet: recipient,
    amount: "25.5",
    recipient_first_time: true,
    previous_transaction_count: 0,
    recipient_name: "Sample",
    address_verified: false,
  };
  const userBody = { wallet_address: sender, display_name: "SafePay user", preferred_language: "en" };
  const guardianBody = { sender_wallet: sender, guardian_wallet: guardian };
  const approvalBody = { ...guardianBody, escrow_id: 4 };
  const txBody = {
    sender_wallet: sender,
    recipient_wallet: recipient,
    amount: "25.5",
    risk_score: 40,
    risk_level: "MEDIUM",
    transaction_hash: `0x${"a".repeat(64)}`,
    escrow_id: 4,
    status: "PENDING",
  };

  await api.health();
  await api.analyzeRisk(riskBody);
  await api.createUser(userBody);
  await api.getUser(sender);
  await api.lookupUsers("9876543210");
  await api.getUserSettings(sender);
  await api.updateUserSettings(sender, { preferred_language: "ta", voice_alerts_enabled: false });
  await api.addGuardian(guardianBody);
  await api.getGuardians(sender);
  await api.requestGuardianApproval(approvalBody);
  await api.recordTransaction(txBody);
  await api.getTransactions(sender);
  await api.getEscrows(sender);
  await api.recordEscrow(txBody);
  await api.updateTransaction(12, { status: "RELEASED" });
  await api.getSecurityStatus(sender);

  assert.deepEqual(calls.map(({ url, init }) => [new URL(url).pathname, init.method || "GET"]), [
    ["/api/health", "GET"],
    ["/api/risk/analyze", "POST"],
    ["/api/users", "POST"],
    [`/api/users/${sender}`, "GET"],
    ["/api/users/lookup", "GET"],
    [`/api/users/${sender}/settings`, "GET"],
    [`/api/users/${sender}/settings`, "PUT"],
    ["/api/guardians", "POST"],
    [`/api/guardians/${sender}`, "GET"],
    ["/api/guardians/approve", "POST"],
    ["/api/transactions", "POST"],
    [`/api/transactions/${sender}`, "GET"],
    ["/api/escrows", "GET"],
    ["/api/escrows", "POST"],
    ["/api/transactions/12", "PUT"],
    [`/api/security/status/${sender}`, "GET"],
  ]);

  assert.deepEqual(JSON.parse(calls[1].init.body), riskBody);
  assert.deepEqual(JSON.parse(calls[2].init.body), userBody);
  assert.equal(new URL(calls[4].url).searchParams.get("query"), "9876543210");
  assert.deepEqual(JSON.parse(calls[6].init.body), { preferred_language: "ta", voice_alerts_enabled: false });
  assert.deepEqual(JSON.parse(calls[7].init.body), guardianBody);
  assert.deepEqual(JSON.parse(calls[9].init.body), approvalBody);
  assert.deepEqual(JSON.parse(calls[10].init.body), txBody);
  assert.deepEqual(JSON.parse(calls[13].init.body), txBody);
  assert.deepEqual(JSON.parse(calls[14].init.body), { status: "RELEASED" });
  assert.equal(calls[0].url, "http://localhost:8000/api/health");
});

test("exposes FastAPI validation details as ApiError", async () => {
  const api = createApiClient({
    fetchImpl: async () => new Response(JSON.stringify({ detail: "Invalid wallet" }), {
      status: 422,
      headers: { "Content-Type": "application/json" },
    }),
  });

  await assert.rejects(api.health(), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 422);
    assert.equal(error.detail, "Invalid wallet");
    return true;
  });
});
