import { describe, expect, it } from "vitest";

import { appConfig } from "@/lib/app-config";
import { emailShell } from "./templates";

describe("emailShell", () => {
  it("renders the configured email frame with preheader, content, and footer", () => {
    const html = emailShell({
      preheader: "Your order is ready",
      eyebrow: "Order update",
      title: "Order EC-1001",
      intro: `Your ${appConfig.name} order has been updated.`
    });

    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Your order is ready");
    expect(html).toContain(appConfig.name);
    expect(html).toContain(appConfig.tagline);
    expect(html).toContain("Order update");
    expect(html).toContain("Order EC-1001");
    expect(html).toContain(`Your ${appConfig.name} order has been updated.`);
    expect(html).toContain(`You received this email because you use ${appConfig.name} marketplace features.`);
  });

  it("escapes user-provided values before rendering", () => {
    const html = emailShell({
      preheader: "Preview <script>",
      eyebrow: "Buyer & seller",
      title: "\"Rare\" game <deal>",
      intro: "Message: <b>cheap</b> & 'sealed'",
      sections: [
        {
          title: "Seller <name>",
          body: "Line with <tag> & \"quote\""
        }
      ],
      details: [
        {
          label: "Order <id>",
          value: "GB & 1001"
        }
      ],
      action: {
        label: "Open <order>",
        href: "https://ecommerce.test/account/orders?x=1&next=<bad>"
      }
    });

    expect(html).toContain("Preview &lt;script&gt;");
    expect(html).toContain("Buyer &amp; seller");
    expect(html).toContain("&quot;Rare&quot; game &lt;deal&gt;");
    expect(html).toContain("Message: &lt;b&gt;cheap&lt;/b&gt; &amp; &#39;sealed&#39;");
    expect(html).toContain("Seller &lt;name&gt;");
    expect(html).toContain("Line with &lt;tag&gt; &amp; &quot;quote&quot;");
    expect(html).toContain("Order &lt;id&gt;");
    expect(html).toContain("GB &amp; 1001");
    expect(html).toContain("Open &lt;order&gt;");
    expect(html).toContain("https://ecommerce.test/account/orders?x=1&amp;next=&lt;bad&gt;");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>cheap</b>");
  });

  it("preserves intentional line breaks in intro and section copy", () => {
    const html = emailShell({
      preheader: "Message received",
      eyebrow: "New message",
      title: "You have a reply",
      intro: "First line\nSecond line",
      sections: [
        {
          body: "Attachment included\nReply in Messages"
        }
      ]
    });

    expect(html).toContain("First line<br />Second line");
    expect(html).toContain("Attachment included<br />Reply in Messages");
  });

  it("renders detail rows, sections, and a CTA only when supplied", () => {
    const emptyHtml = emailShell({
      preheader: "Plain update",
      eyebrow: "Update",
      title: "No extras",
      intro: "Nothing else to render."
    });

    expect(emptyHtml).not.toContain("Open order");
    expect(emptyHtml).not.toContain("Order total");

    const fullHtml = emailShell({
      preheader: "Order placed",
      eyebrow: "New sale",
      title: "You sold an item",
      intro: "A buyer placed an order.",
      details: [
        { label: "Order total", value: "$32.08" },
        { label: "Payment", value: "Payment pending" }
      ],
      sections: [
        { title: "Items", body: "1 x Gran Turismo 7 ($25.08 each)" },
        { body: "Ship after payment is received." }
      ],
      action: {
        label: "Open order",
        href: "https://ecommerce.test/account/seller-orders"
      }
    });

    expect(fullHtml).toContain("Order total");
    expect(fullHtml).toContain("$32.08");
    expect(fullHtml).toContain("Payment pending");
    expect(fullHtml).toContain("Items");
    expect(fullHtml).toContain("1 x Gran Turismo 7 ($25.08 each)");
    expect(fullHtml).toContain("Ship after payment is received.");
    expect(fullHtml).toContain("Open order");
    expect(fullHtml).toContain("https://ecommerce.test/account/seller-orders");
  });
});
