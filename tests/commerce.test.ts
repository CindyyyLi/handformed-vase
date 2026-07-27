import { createHmac } from "node:crypto";
import { createDefaultVaseDesign } from "@/domain/default-vase";
import { digitalCheckoutRequestSchema } from "@/orders/schemas";
import {
  commerceConfiguration,
  publicCommerceConfiguration,
} from "@/server/config";
import {
  createPhysicalPrintOrder,
  digitalOrderStatus,
  processStripeEvent,
  type OrderRow,
  type StripeEventDependencies,
} from "@/server/orders";
import { STL_PRICE_CENTS, verifyStripeSignature } from "@/server/stripe";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

function order(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: "order-1",
    order_number: "HF-S-20260725-ABC123",
    order_type: "stl",
    customer_email: "buyer@example.com",
    design_json: createDefaultVaseDesign(),
    stripe_session_id: "cs_test_secret",
    payment_status: "pending",
    fulfillment_status: "pending",
    stl_path: null,
    ...overrides,
  };
}

describe("Version 4 commerce", () => {
  it("keeps physical readiness independent from Stripe and treats Resend as optional", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-test");
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("STRIPE_STL_PRICE_ID", "");
    vi.stubEnv("RESEND_API_KEY", "");
    const configuration = commerceConfiguration();
    expect(configuration.physical.ready).toBe(true);
    expect(configuration.physical.emailReady).toBe(false);
    expect(configuration.digital.checkoutReady).toBe(false);
  });

  it("requires Supabase, Stripe Test Mode, Price, and a valid base URL for STL checkout", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-test");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_example");
    vi.stubEnv("STRIPE_STL_PRICE_ID", "price_test");
    vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    const configuration = commerceConfiguration();
    expect(configuration.digital.checkoutReady).toBe(true);
    expect(configuration.digital.fulfillmentReady).toBe(false);
    expect(configuration.digital.missingFulfillment).toEqual([
      "STRIPE_WEBHOOK_SECRET",
    ]);
  });

  it("does not expose environment values in production configuration output", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://secret.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "never-send-this-value");
    const output = JSON.stringify(publicCommerceConfiguration());
    expect(output).not.toContain("never-send-this-value");
    expect(output).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(output).not.toContain("https://secret.supabase.co");
  });

  it("rejects browser price input and keeps the fixed $9.99 server amount", () => {
    const parsed = digitalCheckoutRequestSchema.safeParse({
      email: "buyer@example.com",
      design: createDefaultVaseDesign(),
      amount_cents: 1,
    });
    expect(parsed.success).toBe(false);
    expect(STL_PRICE_CENTS).toBe(999);
  });

  it("verifies Stripe webhook signatures and rejects tampering", () => {
    const payload = JSON.stringify({ id: "evt_test" });
    const timestamp = 1_800_000_000;
    const secret = "whsec_test";
    const signature = createHmac("sha256", secret)
      .update(`${timestamp}.${payload}`)
      .digest("hex");
    const header = `t=${timestamp},v1=${signature}`;
    expect(verifyStripeSignature(payload, header, secret, timestamp)).toBe(
      true,
    );
    expect(
      verifyStripeSignature(`${payload}x`, header, secret, timestamp),
    ).toBe(false);
  });

  it("fulfills a Stripe event once when webhook delivery is retried", async () => {
    let claimed = false;
    const fulfill = vi.fn(async () => undefined);
    const dependencies: StripeEventDependencies = {
      claimEvent: async () => {
        if (claimed) return false;
        claimed = true;
        return true;
      },
      completeEvent: async () => undefined,
      findOrder: async () => order(),
      fulfill,
      recordPaymentReference: vi.fn(async () => undefined),
      markPaymentFailed: vi.fn(async () => undefined),
    };
    const event = {
      id: "evt_once",
      type: "checkout.session.completed",
      data: { object: { id: "cs_test_secret", payment_status: "paid" } },
    };
    expect(await processStripeEvent(event, dependencies)).toBe("processed");
    expect(await processStripeEvent(event, dependencies)).toBe("duplicate");
    expect(fulfill).toHaveBeenCalledTimes(1);
  });

  it("does not expose an STL for an unpaid order", async () => {
    const signedUrl = vi.fn(async () => "https://private.example/signed");
    const result = await digitalOrderStatus("cs_test_secret", {
      retrieveSession: async () => ({
        id: "cs_test_secret",
        payment_status: "unpaid",
      }),
      findOrder: async () => order(),
      signedUrl,
    });
    expect(result.status).toBe("unpaid");
    expect(signedUrl).not.toHaveBeenCalled();
  });

  it("returns a short-lived signed URL only for a paid fulfilled order", async () => {
    const signedUrl = vi.fn(async () => "https://private.example/signed");
    const result = await digitalOrderStatus("cs_test_secret", {
      retrieveSession: async () => ({
        id: "cs_test_secret",
        payment_status: "paid",
      }),
      findOrder: async () =>
        order({
          payment_status: "paid",
          fulfillment_status: "fulfilled",
          stl_path: "order-1/vase.stl",
        }),
      signedUrl,
    });
    expect(result).toMatchObject({
      status: "ready",
      downloadUrl: "https://private.example/signed",
      expiresIn: 600,
    });
    expect(signedUrl).toHaveBeenCalledWith("order-1/vase.stl");
  });

  it("keeps a saved physical request when confirmation email fails", async () => {
    const insertedOrders: Record<string, unknown>[] = [];
    const updates: Record<string, unknown>[] = [];
    const result = await createPhysicalPrintOrder(
      {
        customer: {
          name: "Ada Lovelace",
          email: "ada@example.com",
          phone: "",
          country: "US",
          postalCode: "10001",
        },
        quantity: 2,
        physicalSize: "design",
        notes: "Please quote insured shipping.",
        previewDataUrl: `data:image/png;base64,${Buffer.from("preview").toString("base64")}`,
        design: createDefaultVaseDesign(),
      },
      {
        insertDesign: async () => ({ id: "design-1" }),
        insertOrder: async (value) => {
          insertedOrders.push(value);
          return order({
            id: "physical-1",
            order_type: "physical",
            order_number: String(value.order_number),
          });
        },
        updateOrder: async (_id, value) => {
          updates.push(value);
        },
        uploadPreview: async () => undefined,
        email: { send: async () => Promise.reject(new Error("provider down")) },
        emailConfigured: () => true,
      },
    );
    expect(insertedOrders).toHaveLength(1);
    expect(insertedOrders[0]).toMatchObject({
      request_status: "quote_requested",
      quantity: 2,
    });
    expect(result.emailStatus).toBe("error");
    expect(updates).toContainEqual(
      expect.objectContaining({ email_status: "error" }),
    );
  });

  it("saves a physical request when Resend is not configured", async () => {
    const updates: Record<string, unknown>[] = [];
    const send = vi.fn(async () => undefined);
    const result = await createPhysicalPrintOrder(
      {
        customer: {
          name: "Grace Hopper",
          email: "grace@example.com",
          country: "US",
          postalCode: "10001",
        },
        quantity: 1,
        physicalSize: "design",
        previewDataUrl: `data:image/png;base64,${Buffer.from("preview").toString("base64")}`,
        design: createDefaultVaseDesign(),
      },
      {
        insertDesign: async () => ({ id: "design-2" }),
        insertOrder: async (value) =>
          order({
            id: "physical-2",
            order_type: "physical",
            order_number: String(value.order_number),
          }),
        updateOrder: async (_id, value) => {
          updates.push(value);
        },
        uploadPreview: async () => undefined,
        email: { send },
        emailConfigured: () => false,
      },
    );
    expect(result.emailStatus).toBe("not_configured");
    expect(send).not.toHaveBeenCalled();
    expect(updates).toContainEqual(
      expect.objectContaining({ email_status: "not_configured" }),
    );
  });
});
