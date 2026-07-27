import { randomBytes } from "node:crypto";
import type { VaseDesign } from "@/domain/vase-design";
import {
  physicalPrintRequestSchema,
  serializeDesignForOrder,
  type PhysicalPrintRequest,
} from "@/orders/schemas";
import { generateVaseMesh } from "@/geometry/vase-mesh";
import { validatePrint } from "@/validation/print-validation";
import { appBaseUrl, emailServiceConfigured } from "./config";
import {
  adminOrderEmail,
  customerQuoteEmail,
  resendEmailService,
  type EmailService,
} from "./email";
import { generateStlFromDesign } from "./stl-generation";
import {
  createStripeCheckoutSession,
  retrieveStripeCheckoutSession,
  STL_CURRENCY,
  STL_PRICE_CENTS,
  type StripeCheckoutSession,
} from "./stripe";
import {
  callRpc,
  createSignedObjectUrl,
  insertRow,
  selectRows,
  updateRows,
  uploadPrivateObject,
  upsertRow,
} from "./supabase";

export interface OrderRow {
  id: string;
  order_number: string;
  order_type: "physical" | "stl";
  customer_email: string;
  design_json: VaseDesign;
  stripe_session_id: string | null;
  payment_status: string;
  fulfillment_status: string;
  stl_path: string | null;
}

interface DesignRow {
  id: string;
}

export function createOrderNumber(prefix: "P" | "S"): string {
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return `HF-${prefix}-${day}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

function assertPrintReady(design: VaseDesign): void {
  const mesh = generateVaseMesh(design);
  const validation = validatePrint(design, mesh);
  if (validation.status === "Cannot Apply") {
    throw new Error(
      validation.messages[0]?.message ?? "This design is not ready to print.",
    );
  }
}

export interface PhysicalOrderDependencies {
  insertDesign: (value: Record<string, unknown>) => Promise<DesignRow>;
  insertOrder: (value: Record<string, unknown>) => Promise<OrderRow>;
  updateOrder: (
    orderId: string,
    value: Record<string, unknown>,
  ) => Promise<void>;
  uploadPreview: (path: string, bytes: Uint8Array) => Promise<void>;
  email: EmailService;
  emailConfigured: () => boolean;
}

const physicalDependencies: PhysicalOrderDependencies = {
  insertDesign: (value) => insertRow<DesignRow>("designs", value),
  insertOrder: (value) => insertRow<OrderRow>("orders", value),
  updateOrder: async (orderId, value) => {
    await updateRows("orders", `id=eq.${encodeURIComponent(orderId)}`, value);
  },
  uploadPreview: (path, bytes) =>
    uploadPrivateObject("order-previews", path, bytes, "image/png"),
  email: resendEmailService,
  emailConfigured: emailServiceConfigured,
};

export async function createPhysicalPrintOrder(
  rawInput: unknown,
  dependencies: PhysicalOrderDependencies = physicalDependencies,
) {
  const input = physicalPrintRequestSchema.parse(rawInput);
  assertPrintReady(input.design);
  const orderNumber = createOrderNumber("P");
  const design = await dependencies.insertDesign({
    ...serializeDesignForOrder(input.design),
    source: "physical_quote",
  });
  const order = await dependencies.insertOrder({
    order_number: orderNumber,
    order_type: "physical",
    design_id: design.id,
    ...serializeDesignForOrder(input.design),
    customer_name: input.customer.name,
    customer_email: input.customer.email,
    customer_phone: input.customer.phone || null,
    shipping_address: {
      country: input.customer.country,
      postalCode: input.customer.postalCode,
    },
    quantity: input.quantity,
    physical_size: input.physicalSize,
    customer_notes: input.notes || null,
    request_status: "quote_requested",
    payment_status: "not_applicable",
    fulfillment_status: "quote_requested",
    email_status: "pending",
  });

  const previewPath = `${order.id}/preview.png`;
  const previewBytes = Buffer.from(
    input.previewDataUrl.split(",")[1],
    "base64",
  );
  await dependencies.uploadPreview(previewPath, previewBytes);
  await dependencies.updateOrder(order.id, { preview_path: previewPath });

  if (!dependencies.emailConfigured()) {
    await dependencies.updateOrder(order.id, {
      email_status: "not_configured",
      email_error: null,
    });
    return { orderNumber, emailStatus: "not_configured" as const };
  }

  const customerMessage = customerQuoteEmail(orderNumber);
  customerMessage.to = input.customer.email;
  const results = await Promise.allSettled([
    dependencies.email.send(customerMessage),
    dependencies.email.send(adminOrderEmail(orderNumber, "physical")),
  ]);
  const failures = results.filter(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (failures.length) {
    await dependencies.updateOrder(order.id, {
      email_status: "error",
      email_error: failures
        .map((failure) => String(failure.reason))
        .join(" | ")
        .slice(0, 1000),
    });
    return { orderNumber, emailStatus: "error" as const };
  }
  await dependencies.updateOrder(order.id, {
    email_status: "sent",
    email_error: null,
  });
  return { orderNumber, emailStatus: "sent" as const };
}

export async function createDigitalCheckout(input: {
  email: string;
  design: VaseDesign;
}) {
  assertPrintReady(input.design);
  const orderNumber = createOrderNumber("S");
  const design = await insertRow<DesignRow>("designs", {
    ...serializeDesignForOrder(input.design),
    source: "stl_checkout",
  });
  const order = await insertRow<OrderRow>("orders", {
    order_number: orderNumber,
    order_type: "stl",
    design_id: design.id,
    ...serializeDesignForOrder(input.design),
    customer_email: input.email,
    amount_cents: STL_PRICE_CENTS,
    currency: STL_CURRENCY,
    request_status: "checkout_pending",
    payment_status: "pending",
    fulfillment_status: "pending",
    email_status: "pending",
  });
  const session = await createStripeCheckoutSession({
    orderId: order.id,
    orderNumber,
    email: input.email,
    successUrl: `${appBaseUrl()}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${appBaseUrl()}/studio?checkout=cancelled`,
  });
  if (!session.url) throw new Error("Stripe did not return a Checkout URL.");
  await updateRows("orders", `id=eq.${encodeURIComponent(order.id)}`, {
    stripe_session_id: session.id,
  });
  return { orderNumber, url: session.url };
}

async function orderBySession(sessionId: string): Promise<OrderRow | null> {
  const rows = await selectRows<OrderRow>(
    "orders",
    `stripe_session_id=eq.${encodeURIComponent(sessionId)}&order_type=eq.stl&limit=1`,
  );
  return rows[0] ?? null;
}

export function canDownloadOrder(
  order: Pick<OrderRow, "payment_status" | "fulfillment_status" | "stl_path">,
): boolean {
  return (
    order.payment_status === "paid" &&
    order.fulfillment_status === "fulfilled" &&
    Boolean(order.stl_path)
  );
}

export async function fulfillPaidStlOrder(order: OrderRow): Promise<void> {
  if (canDownloadOrder(order)) return;
  let recoveryUrl = "";
  try {
    const stl = generateStlFromDesign(order.design_json);
    const path = `${order.id}/handformed-${order.order_number}.stl`;
    await uploadPrivateObject(
      "paid-stl",
      path,
      new TextEncoder().encode(stl),
      "model/stl",
    );
    await updateRows("orders", `id=eq.${encodeURIComponent(order.id)}`, {
      payment_status: "paid",
      fulfillment_status: "fulfilled",
      stl_path: path,
      fulfilled_at: new Date().toISOString(),
    });
    recoveryUrl = `${appBaseUrl()}/checkout/success?session_id=${encodeURIComponent(order.stripe_session_id ?? "")}`;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    await updateRows("orders", `id=eq.${encodeURIComponent(order.id)}`, {
      payment_status: "paid",
      fulfillment_status: "fulfillment_error",
      fulfillment_error: detail.slice(0, 1000),
    });
    await resendEmailService
      .send(adminOrderEmail(order.order_number, "fulfillment_error"))
      .catch(() => undefined);
    return;
  }
  try {
    if (!emailServiceConfigured()) {
      await updateRows("orders", `id=eq.${encodeURIComponent(order.id)}`, {
        email_status: "not_configured",
        email_error: null,
      });
      return;
    }
    await resendEmailService.send({
      to: order.customer_email,
      subject: `Your Handformed STL ${order.order_number}`,
      html: `<p>Your printable vase is ready.</p><p><a href="${recoveryUrl}">Recover your secure download</a>. The download URL itself is short-lived.</p>`,
    });
    await updateRows("orders", `id=eq.${encodeURIComponent(order.id)}`, {
      email_status: "sent",
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    await updateRows("orders", `id=eq.${encodeURIComponent(order.id)}`, {
      email_status: "error",
      email_error: detail.slice(0, 1000),
    });
  }
}

export interface StripeEvent {
  id: string;
  type: string;
  data: { object: StripeCheckoutSession };
}

export interface StripeEventDependencies {
  claimEvent: (eventId: string, eventType: string) => Promise<boolean>;
  completeEvent: (eventId: string, eventType: string) => Promise<void>;
  findOrder: (sessionId: string) => Promise<OrderRow | null>;
  fulfill: (order: OrderRow) => Promise<void>;
  recordPaymentReference: (
    orderId: string,
    paymentIntent: string | null,
  ) => Promise<void>;
  markPaymentFailed: (orderId: string) => Promise<void>;
}

const stripeEventDependencies: StripeEventDependencies = {
  claimEvent: async (eventId, eventType) => {
    return callRpc<boolean>("claim_stripe_event", {
      p_event_id: eventId,
      p_event_type: eventType,
    });
  },
  completeEvent: async (eventId, eventType) => {
    await upsertRow(
      "processed_stripe_events",
      {
        event_id: eventId,
        event_type: eventType,
        status: "completed",
        processed_at: new Date().toISOString(),
      },
      "event_id",
    );
  },
  findOrder: orderBySession,
  fulfill: fulfillPaidStlOrder,
  recordPaymentReference: async (orderId, paymentIntent) => {
    await updateRows("orders", `id=eq.${encodeURIComponent(orderId)}`, {
      payment_status: "paid",
      stripe_payment_intent_id: paymentIntent,
    });
  },
  markPaymentFailed: async (orderId) => {
    await updateRows("orders", `id=eq.${encodeURIComponent(orderId)}`, {
      payment_status: "failed",
    });
  },
};

export async function processStripeEvent(
  event: StripeEvent,
  dependencies: StripeEventDependencies = stripeEventDependencies,
): Promise<"processed" | "duplicate"> {
  if (!(await dependencies.claimEvent(event.id, event.type)))
    return "duplicate";

  const session = event.data.object;
  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const order = await dependencies.findOrder(session.id);
    if (order && session.payment_status === "paid") {
      await dependencies.recordPaymentReference(
        order.id,
        session.payment_intent ?? null,
      );
      await dependencies.fulfill({ ...order, payment_status: "paid" });
    }
  } else if (event.type === "checkout.session.async_payment_failed") {
    const order = await dependencies.findOrder(session.id);
    if (order) {
      await dependencies.markPaymentFailed(order.id);
    }
  }
  await dependencies.completeEvent(event.id, event.type);
  return "processed";
}

export interface DigitalStatusDependencies {
  retrieveSession: (sessionId: string) => Promise<StripeCheckoutSession>;
  findOrder: (sessionId: string) => Promise<OrderRow | null>;
  signedUrl: (path: string) => Promise<string>;
}

const digitalStatusDependencies: DigitalStatusDependencies = {
  retrieveSession: retrieveStripeCheckoutSession,
  findOrder: orderBySession,
  signedUrl: (path) => createSignedObjectUrl("paid-stl", path, 600),
};

export async function digitalOrderStatus(
  sessionId: string,
  dependencies: DigitalStatusDependencies = digitalStatusDependencies,
) {
  const stripeSession = await dependencies.retrieveSession(sessionId);
  const order = await dependencies.findOrder(sessionId);
  if (!order || stripeSession.payment_status !== "paid") {
    return { status: "unpaid" as const };
  }
  if (order.fulfillment_status === "fulfillment_error") {
    return {
      status: "fulfillment_error" as const,
      orderNumber: order.order_number,
    };
  }
  if (!canDownloadOrder(order)) {
    return { status: "processing" as const, orderNumber: order.order_number };
  }
  return {
    status: "ready" as const,
    orderNumber: order.order_number,
    downloadUrl: await dependencies.signedUrl(order.stl_path!),
    expiresIn: 600,
  };
}

export type { PhysicalPrintRequest };
