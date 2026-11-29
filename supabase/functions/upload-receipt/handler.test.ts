// The whole upload flow with a fake Supabase backend and a fake Turnstile.
// Run: npm run test:edge
import { assertEquals } from "jsr:@std/assert@1";
import { type Backend, type BookingRow, createHandler } from "./handler.ts";
import { MAX_RECEIPT_BYTES, sha256Hex } from "../_shared/lib.ts";

const TOKEN = "a".repeat(64);
const BOOKING_ID = "3f2b1c4d-1111-4222-8333-444455556666";
const VENUE_ID = "9e8d7c6b-1111-4222-8333-444455556666";
const NOW = new Date("2030-01-07T02:00:00Z");
const JPG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

/** A fake backend that records what the handler did. */
function fakeBackend(opts: { booking?: Partial<BookingRow> | null; uploadOk?: boolean; submitCode?: string } = {}) {
  const calls = { uploads: [] as string[], removes: [] as string[], submits: 0 };
  const backend: Backend = {
    async getBooking() {
      if (opts.booking === null) return null;
      return {
        id: BOOKING_ID, venue_id: VENUE_ID, status: "held",
        hold_expires_at: "2030-01-07T02:30:00Z", access_token_hash: await sha256Hex(TOKEN),
        ...opts.booking,
      };
    },
    async uploadReceipt(path) { calls.uploads.push(path); return { ok: opts.uploadOk ?? true }; },
    async removeReceipt(path) { calls.removes.push(path); },
    async submitReceipt() {
      calls.submits++;
      return opts.submitCode
        ? { ok: false, code: opts.submitCode }
        : { ok: true, status: "awaiting_approval", submittedAt: NOW.toISOString() };
    },
  };
  return { backend, calls };
}

const turnstileOk = () => Promise.resolve(new Response(JSON.stringify({ success: true })));
const turnstileNo = () => Promise.resolve(new Response(JSON.stringify({ success: false })));

function request(fields: Record<string, string | Blob> = {}): Request {
  const form = new FormData();
  const all: Record<string, string | Blob> = {
    booking_id: BOOKING_ID, access_token: TOKEN, reference_no: "GC 1234 5678", turnstile_token: "tt",
    file: new File([JPG_BYTES], "receipt.jpg", { type: "image/jpeg" }),
    ...fields,
  };
  for (const [k, v] of Object.entries(all)) form.append(k, v);
  return new Request("http://local/upload-receipt", { method: "POST", body: form });
}

function handlerWith(backend: Backend, extra: { secret?: string | undefined; fetchFn?: typeof fetch } = {}) {
  return createHandler({
    backend,
    turnstileSecret: "secret" in extra ? extra.secret : "test-secret",
    fetchFn: extra.fetchFn ?? turnstileOk,
    now: () => NOW,
    newId: () => "fixed-id",
    log: () => {},
  });
}

async function body(res: Response) { return await res.json(); }

Deno.test("happy path: uploads into {venue}/{booking}/ and submits", async () => {
  const { backend, calls } = fakeBackend();
  const res = await handlerWith(backend)(request());
  assertEquals(res.status, 200);
  assertEquals((await body(res)).status, "awaiting_approval");
  assertEquals(calls.uploads, [`${VENUE_ID}/${BOOKING_ID}/fixed-id.jpg`]);
  assertEquals(calls.removes, []);
});

Deno.test("if submit_receipt fails, the uploaded file is deleted (no orphans)", async () => {
  const { backend, calls } = fakeBackend({ submitCode: "CB008" });
  const res = await handlerWith(backend)(request());
  assertEquals(res.status, 409);
  assertEquals((await body(res)).error, "CB008");
  assertEquals(calls.removes, calls.uploads, "the same file that was uploaded is removed");
  assertEquals(calls.removes.length, 1);
});

Deno.test("wrong token: refused before anything is uploaded", async () => {
  const { backend, calls } = fakeBackend();
  const res = await handlerWith(backend)(request({ access_token: "b".repeat(64) }));
  assertEquals((await body(res)).error, "CB006");
  assertEquals(calls.uploads.length, 0);
});

Deno.test("unknown booking: same answer as wrong token", async () => {
  const { backend } = fakeBackend({ booking: null });
  assertEquals((await body(await handlerWith(backend)(request()))).error, "CB006");
});

Deno.test("expired hold: refused before upload", async () => {
  const { backend, calls } = fakeBackend({ booking: { hold_expires_at: "2030-01-07T01:59:00Z" } });
  assertEquals((await body(await handlerWith(backend)(request()))).error, "CB007");
  assertEquals(calls.uploads.length, 0);
});

Deno.test("already paid booking: refused", async () => {
  const { backend } = fakeBackend({ booking: { status: "awaiting_approval" } });
  assertEquals((await body(await handlerWith(backend)(request()))).error, "CB007");
});

Deno.test("Turnstile says no: refused before upload", async () => {
  const { backend, calls } = fakeBackend();
  const res = await handlerWith(backend, { fetchFn: turnstileNo })(request());
  assertEquals(res.status, 403);
  assertEquals(calls.uploads.length, 0);
});

Deno.test("no Turnstile secret configured: uploads are off (fail closed)", async () => {
  const { backend, calls } = fakeBackend();
  const res = await handlerWith(backend, { secret: undefined })(request());
  assertEquals(res.status, 503);
  assertEquals(calls.uploads.length, 0);
});

Deno.test("a PDF named receipt.jpg is refused", async () => {
  const { backend, calls } = fakeBackend();
  const pdf = new File([new TextEncoder().encode("%PDF-1.7")], "receipt.jpg", { type: "image/jpeg" });
  const res = await handlerWith(backend)(request({ file: pdf }));
  assertEquals(res.status, 415);
  assertEquals(calls.uploads.length, 0);
});

Deno.test("a file over 5 MB is refused", async () => {
  const { backend } = fakeBackend();
  const big = new Uint8Array(MAX_RECEIPT_BYTES + 1);
  big.set([0xff, 0xd8, 0xff]);
  const res = await handlerWith(backend)(request({ file: new File([big], "big.jpg") }));
  assertEquals(res.status, 413);
});

Deno.test("missing file or bad booking id: 400", async () => {
  const { backend } = fakeBackend();
  const noFile = new FormData();
  noFile.append("booking_id", BOOKING_ID);
  const res = await handlerWith(backend)(new Request("http://local", { method: "POST", body: noFile }));
  assertEquals(res.status, 400);
  assertEquals((await handlerWith(backend)(request({ booking_id: "nope" }))).status, 400);
});

Deno.test("bad reference format: refused with the friendly message", async () => {
  const { backend } = fakeBackend();
  assertEquals((await body(await handlerWith(backend)(request({ reference_no: "<x>" })))).error, "CB010");
});

Deno.test("storage upload fails: 502 and nothing submitted", async () => {
  const { backend, calls } = fakeBackend({ uploadOk: false });
  const res = await handlerWith(backend)(request());
  assertEquals(res.status, 502);
  assertEquals(calls.submits, 0);
});

Deno.test("CORS preflight and wrong method", async () => {
  const { backend } = fakeBackend();
  const pre = await handlerWith(backend)(new Request("http://local", { method: "OPTIONS" }));
  assertEquals(pre.headers.get("Access-Control-Allow-Origin"), "*");
  assertEquals((await handlerWith(backend)(new Request("http://local", { method: "GET" }))).status, 405);
});

// ---------------------------------------------------------------------
// Step 6: owner alert after a successful upload
// ---------------------------------------------------------------------
Deno.test("after a successful upload, the owner alert is sent once for that booking", async () => {
  const { backend } = fakeBackend();
  const notified: string[] = [];
  const handle = createHandler({
    backend, turnstileSecret: "s", fetchFn: turnstileOk, now: () => NOW, newId: () => "fixed-id", log: () => {},
    notifyOwner: async (id) => { notified.push(id); },
  });
  assertEquals((await handle(request())).status, 200);
  assertEquals(notified, [BOOKING_ID]);
});

Deno.test("if the owner alert fails, the customer still gets success (booking is saved)", async () => {
  const { backend } = fakeBackend();
  const logs: string[] = [];
  const handle = createHandler({
    backend, turnstileSecret: "s", fetchFn: turnstileOk, now: () => NOW, newId: () => "fixed-id",
    log: (msg) => { logs.push(msg); },
    notifyOwner: () => Promise.reject(new Error("Resend is down")),
  });
  const res = await handle(request());
  assertEquals(res.status, 200);
  assertEquals((await res.json()).status, "awaiting_approval");
  assertEquals(logs.some((m) => m.includes("owner alert failed")), true, "the failure is logged");
});

Deno.test("no owner alert when the upload is refused", async () => {
  const { backend } = fakeBackend({ submitCode: "CB008" });
  const notified: string[] = [];
  const handle = createHandler({
    backend, turnstileSecret: "s", fetchFn: turnstileOk, now: () => NOW, newId: () => "fixed-id", log: () => {},
    notifyOwner: async (id) => { notified.push(id); },
  });
  assertEquals((await handle(request())).status, 409);
  assertEquals(notified, []);
});
