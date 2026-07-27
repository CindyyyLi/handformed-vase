"use client";

import type { VaseDesign } from "@/domain/vase-design";
import type { PrintValidationResult } from "@/validation/print-validation";
import { useEffect, useState } from "react";

interface CommerceConfig {
  environment: "development" | "production";
  physical: {
    ready: boolean;
    emailReady: boolean;
    missingRequired?: string[];
  };
  digital: {
    checkoutReady: boolean;
    fulfillmentReady: boolean;
    emailReady: boolean;
    missingCheckout?: string[];
    missingFulfillment?: string[];
  };
  services?: {
    supabase: boolean;
    stripeTestMode: boolean;
    stripePrice: boolean;
    stripeWebhook: boolean;
    applicationBaseUrl: boolean;
    resend: boolean;
  };
}

interface PhysicalForm {
  name: string;
  email: string;
  phone: string;
  country: string;
  postalCode: string;
  quantity: number;
  physicalSize: "small" | "design" | "large";
  notes: string;
}

const EMPTY_FORM: PhysicalForm = {
  name: "",
  email: "",
  phone: "",
  country: "",
  postalCode: "",
  quantity: 1,
  physicalSize: "design",
  notes: "",
};

function capturePreview(): string | null {
  const canvas = document.querySelector<HTMLCanvasElement>(
    "[data-testid='vase-viewport'] canvas",
  );
  try {
    return canvas?.toDataURL("image/png") ?? null;
  } catch {
    return null;
  }
}

export function ReviewPurchase({
  design,
  validation,
}: {
  design: VaseDesign;
  validation: PrintValidationResult;
}) {
  const [config, setConfig] = useState<CommerceConfig | null>(null);
  const [showPhysical, setShowPhysical] = useState(false);
  const [showDigital, setShowDigital] = useState(false);
  const [form, setForm] = useState<PhysicalForm>(EMPTY_FORM);
  const [digitalEmail, setDigitalEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/commerce/config")
      .then((response) => response.json())
      .then(setConfig)
      .catch(() =>
        setConfig({
          environment: "production",
          physical: { ready: false, emailReady: false },
          digital: {
            checkoutReady: false,
            fulfillmentReady: false,
            emailReady: false,
          },
        }),
      );
  }, []);

  const valid = validation.status !== "Cannot Apply";
  const development = config?.environment === "development";
  const physicalReady = config?.physical.ready === true;
  const digitalReady = config?.digital.checkoutReady === true;

  const submitPhysical = async (event: React.FormEvent) => {
    event.preventDefault();
    const previewDataUrl = capturePreview();
    if (!previewDataUrl) {
      setMessage("The preview could not be captured. Please try again.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/orders/physical", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customer: {
            name: form.name,
            email: form.email,
            phone: form.phone,
            country: form.country,
            postalCode: form.postalCode,
          },
          quantity: form.quantity,
          physicalSize: form.physicalSize,
          notes: form.notes,
          previewDataUrl,
          design,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Request failed.");
      window.location.assign(
        `/request/confirmation?order=${encodeURIComponent(result.orderNumber)}&email=${encodeURIComponent(result.emailStatus)}`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  };

  const startCheckout = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/checkout/stl", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: digitalEmail, design }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Checkout failed.");
      window.location.assign(result.url);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Checkout failed.");
      setBusy(false);
    }
  };

  return (
    <section className="purchase-options" aria-label="Purchase options">
      <button
        className="review-primary"
        disabled={!valid}
        onClick={() => setShowPhysical((current) => !current)}
        type="button"
      >
        Order a Physical Vase
      </button>
      <button
        className="review-secondary"
        data-testid="buy-stl"
        disabled={!valid}
        onClick={() => setShowDigital((current) => !current)}
        type="button"
      >
        Buy STL — $9.99
      </button>

      {config && (!physicalReady || !digitalReady) ? (
        <p className="commerce-setup" data-testid="commerce-setup">
          Open either option for its current availability and setup details.
        </p>
      ) : null}

      {development && config?.services ? (
        <dl className="commerce-status" data-testid="commerce-status">
          {[
            ["Supabase", config.services.supabase, false],
            ["Stripe Test Mode", config.services.stripeTestMode, false],
            ["Stripe Price", config.services.stripePrice, false],
            ["Stripe Webhook", config.services.stripeWebhook, false],
            ["Application URL", config.services.applicationBaseUrl, false],
            ["Resend", config.services.resend, true],
          ].map(([label, ready, optional]) => (
            <div key={String(label)}>
              <dt>{label}</dt>
              <dd data-ready={ready ? "true" : "false"}>
                {ready ? "Configured" : optional ? "Optional" : "Missing"}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {showPhysical ? (
        <form className="purchase-form" onSubmit={submitPhysical}>
          <h3>Request a Print</h3>
          {!physicalReady ? (
            <div className="purchase-setup-panel" role="status">
              <strong>Setup required</strong>
              <p>
                {development
                  ? `Missing: ${config?.physical.missingRequired?.join(", ") || "Supabase"}.`
                  : "Physical print requests are temporarily unavailable."}
              </p>
            </div>
          ) : null}
          {physicalReady && !config?.physical.emailReady ? (
            <p className="purchase-optional-note" role="status">
              The request will be saved, but confirmation email delivery is
              currently unavailable.
            </p>
          ) : null}
          <input
            aria-label="Customer name"
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            placeholder="Name"
            required
            value={form.name}
          />
          <input
            aria-label="Email"
            onChange={(event) =>
              setForm({ ...form, email: event.target.value })
            }
            placeholder="Email"
            required
            type="email"
            value={form.email}
          />
          <input
            aria-label="Phone optional"
            onChange={(event) =>
              setForm({ ...form, phone: event.target.value })
            }
            placeholder="Phone (optional)"
            value={form.phone}
          />
          <div className="purchase-form-row">
            <input
              aria-label="Country"
              onChange={(event) =>
                setForm({ ...form, country: event.target.value })
              }
              placeholder="Country"
              required
              value={form.country}
            />
            <input
              aria-label="ZIP or postal code"
              onChange={(event) =>
                setForm({ ...form, postalCode: event.target.value })
              }
              placeholder="ZIP / postal code"
              required
              value={form.postalCode}
            />
          </div>
          <div className="purchase-form-row">
            <input
              aria-label="Quantity"
              max={20}
              min={1}
              onChange={(event) =>
                setForm({ ...form, quantity: Number(event.target.value) })
              }
              required
              type="number"
              value={form.quantity}
            />
            <select
              aria-label="Desired physical size"
              onChange={(event) =>
                setForm({
                  ...form,
                  physicalSize: event.target
                    .value as PhysicalForm["physicalSize"],
                })
              }
              value={form.physicalSize}
            >
              <option value="small">Small · 15 cm</option>
              <option value="design">
                As designed · {design.height / 10} cm
              </option>
              <option value="large">Large · 25 cm</option>
            </select>
          </div>
          <textarea
            aria-label="Customer notes optional"
            onChange={(event) =>
              setForm({ ...form, notes: event.target.value })
            }
            placeholder="Notes (optional)"
            value={form.notes}
          />
          <p>
            {design.material} ·{" "}
            {design.gradient === "none" ? design.color : design.gradient}
          </p>
          <button
            disabled={busy || !physicalReady}
            title={
              physicalReady
                ? undefined
                : "Supabase setup is required to save a print request."
            }
            type="submit"
          >
            {busy ? "Saving request…" : "Submit quote request"}
          </button>
        </form>
      ) : null}

      {showDigital ? (
        <form className="purchase-form" onSubmit={startCheckout}>
          <h3>Buy the printable STL</h3>
          {!digitalReady ? (
            <div className="purchase-setup-panel" role="status">
              <strong>Setup required</strong>
              <p>
                {development
                  ? `Missing: ${config?.digital.missingCheckout?.join(", ") || "checkout services"}.`
                  : "STL checkout is temporarily unavailable."}
              </p>
            </div>
          ) : null}
          {digitalReady && !config?.digital.fulfillmentReady ? (
            <p className="purchase-optional-note" role="status">
              Checkout is configured, but verified webhook fulfillment still
              requires setup before testing a purchase.
            </p>
          ) : null}
          <input
            aria-label="Delivery email"
            onChange={(event) => setDigitalEmail(event.target.value)}
            placeholder="Email for your download"
            required
            type="email"
            value={digitalEmail}
          />
          <p>Stripe-hosted test checkout · fixed price $9.99 USD.</p>
          <button
            disabled={busy || !digitalReady}
            title={
              digitalReady
                ? undefined
                : "Stripe Test Mode and Supabase setup are required."
            }
            type="submit"
          >
            {busy ? "Opening checkout…" : "Continue to Stripe"}
          </button>
        </form>
      ) : null}
      {message ? (
        <p className="purchase-message" role="status">
          {message}
        </p>
      ) : null}
      <p className="stl-color-note">
        STL contains printable geometry only; material, solid color, and
        gradient appearance are not embedded in the file.
      </p>
    </section>
  );
}
