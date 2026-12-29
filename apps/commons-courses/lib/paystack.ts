import crypto from "crypto";
import { paystackKey, type PaystackMerchant } from "./paystack-routing";

const PAYSTACK_BASE_URL = "https://api.paystack.co";

export type PaystackCustomField = {
  display_name: string;
  variable_name: string;
  value: string;
};

export type PaystackMetadata = Record<string, unknown> & {
  custom_fields?: PaystackCustomField[];
};

export type PaystackInitializeTransactionInput = {
  email: string;
  amount: number;
  currency: string;
  reference: string;
  callback_url: string;
  channels?: Array<
    "card" | "bank" | "ussd" | "qr" | "mobile_money" | "bank_transfer"
  >;
  subaccount?: string;
  bearer?: "account" | "subaccount";
  transaction_charge?: number;
  metadata?: PaystackMetadata;
};

export type PaystackInitializeTransaction = {
  authorization_url: string;
  access_code: string;
  reference: string;
};

export type PaystackEvent = {
  event: string;
  data: {
    reference: string;
    id?: number | string;
    paid_at?: string | null;
    domain?: "live" | "test";
    status: string;
    amount: number;
    currency: string;
    channel?: string;
    subaccount?: { subaccount_code?: string };
    metadata?: Record<string, unknown>;
  };
};

export type PaystackVerifiedTransaction = PaystackEvent["data"];

export async function initializePaystackTransaction(
  input: PaystackInitializeTransactionInput,
  merchant: PaystackMerchant,
) {
  const res = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${paystackKey(merchant)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ...input,
      metadata: {
        ...input.metadata,
        application: "commonlab",
        paystackMerchant: merchant,
      },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });

  const json = await res.json();
  if (!res.ok || !json.status) {
    throw new Error(
      json.message || "Paystack transaction initialization failed.",
    );
  }

  if (
    json.data?.reference !== input.reference ||
    new URL(json.data.authorization_url).origin !==
      "https://checkout.paystack.com"
  )
    throw new Error("Unexpected Paystack checkout");
  return json.data as PaystackInitializeTransaction;
}

export function verifyPaystackWebhookSignature(
  body: string,
  signature: string,
  merchant: PaystackMerchant,
) {
  if (!/^[a-f0-9]{128}$/i.test(signature)) return false;
  let key;
  try {
    key = paystackKey(merchant);
  } catch {
    return false;
  }
  const hash = crypto.createHmac("sha512", key).update(body).digest();
  return crypto.timingSafeEqual(hash, Buffer.from(signature, "hex"));
}

export async function verifyPaystackTransaction(
  reference: string,
  merchant: PaystackMerchant,
) {
  const res = await fetch(
    `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: {
        Authorization: `Bearer ${paystackKey(merchant)}`,
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    },
  );

  const json = await res.json();
  if (!res.ok || !json.status) {
    throw new Error(
      json.message || "Paystack transaction verification failed.",
    );
  }

  if (json.data?.reference !== reference) {
    throw new Error("Paystack returned a different transaction reference.");
  }
  return json.data as PaystackVerifiedTransaction;
}

// Keep webhook payloads, merchant URLs and payer details inside the provider
// boundary. A failed lookup is different from a successful delivery.
export async function paystackWebhookDelivery(
  transactionId: number | string,
  expectedUrl: string,
  merchant: PaystackMerchant,
) {
  const headers = { Authorization: `Bearer ${paystackKey(merchant)}` };
  async function read(path: string) {
    const response = await fetch(
      `${PAYSTACK_BASE_URL}/integration/webhooks/${path}`,
      {
        headers,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!response.ok) return { http: response.status, data: null };
    const json = await response.json();
    return { http: response.status, data: json.status ? json.data : null };
  }
  const [lookup, endpoints] = await Promise.allSettled([
    read(
      "events/lookup?reference=" + encodeURIComponent(String(transactionId)),
    ),
    read("endpoints"),
  ]);
  const event = lookup.status === "fulfilled" ? lookup.value.data : null;
  const list = endpoints.status === "fulfilled" ? endpoints.value.data : null;
  return {
    lookupHttp: lookup.status === "fulfilled" ? lookup.value.http : null,
    delivery:
      event && String(event.category_row_id) === String(transactionId)
        ? {
            event: event.event_name,
            status: event.status,
            responseCode: event.response_code,
            attempts: event.trial_count,
            toCommonLab: event.webhook_url === expectedUrl,
          }
        : null,
    endpointsHttp:
      endpoints.status === "fulfilled" ? endpoints.value.http : null,
    enabledCommonLabEndpoint: Array.isArray(list)
      ? list.some(
          (endpoint) =>
            endpoint.enabled && endpoint.webhook_url === expectedUrl,
        )
      : null,
  };
}
