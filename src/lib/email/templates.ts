import { appConfig } from "@/lib/app-config";

type EmailAction = {
  label: string;
  href: string;
};

type EmailShellInput = {
  preheader: string;
  eyebrow: string;
  title: string;
  intro: string;
  sections?: Array<{
    title?: string;
    body: string;
  }>;
  details?: Array<{
    label: string;
    value: string;
  }>;
  action?: EmailAction;
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function paragraphHtml(value: string) {
  return escapeHtml(value).replaceAll("\n", "<br />");
}

export function emailShell({
  preheader,
  eyebrow,
  title,
  intro,
  sections = [],
  details = [],
  action
}: EmailShellInput) {
  return `<!doctype html>
<html>
  <body style="margin:0;background:#f5f5f5;color:#111820;font-family:Arial,Helvetica,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5f5;padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border:1px solid #d8d8d8;border-radius:14px;overflow:hidden;">
            <tr>
              <td style="padding:28px 30px 18px;border-bottom:1px solid #eeeeee;">
                <table role="presentation" cellspacing="0" cellpadding="0">
                  <tr>
                    <td style="width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#f97316,#2563eb,#16a34a);color:#ffffff;font-weight:800;text-align:center;font-size:18px;">${escapeHtml(appConfig.shortName)}</td>
                    <td style="padding-left:14px;">
                      <div style="font-size:22px;font-weight:800;letter-spacing:0;">${escapeHtml(appConfig.name)}</div>
                      <div style="font-size:13px;color:#5f6368;">${escapeHtml(appConfig.tagline)}</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 30px;">
                <div style="font-size:13px;font-weight:800;color:#2454d6;text-transform:uppercase;margin-bottom:10px;">${escapeHtml(eyebrow)}</div>
                <h1 style="font-size:30px;line-height:1.08;margin:0 0 14px;color:#111820;">${escapeHtml(title)}</h1>
                <p style="font-size:16px;line-height:1.55;margin:0 0 22px;color:#3f4349;">${paragraphHtml(intro)}</p>
                ${
                  details.length
                    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #eeeeee;border-radius:10px;margin:0 0 22px;">
                        ${details
                          .map(
                            (detail) => `<tr>
                              <td style="padding:12px 14px;color:#5f6368;font-size:14px;border-bottom:1px solid #eeeeee;">${escapeHtml(detail.label)}</td>
                              <td align="right" style="padding:12px 14px;color:#111820;font-size:14px;font-weight:800;border-bottom:1px solid #eeeeee;">${escapeHtml(detail.value)}</td>
                            </tr>`
                          )
                          .join("")}
                      </table>`
                    : ""
                }
                ${sections
                  .map(
                    (section) => `<div style="background:#fafafa;border:1px solid #eeeeee;border-radius:10px;padding:16px;margin:0 0 16px;">
                      ${section.title ? `<div style="font-weight:800;margin-bottom:8px;">${escapeHtml(section.title)}</div>` : ""}
                      <div style="font-size:15px;line-height:1.55;color:#3f4349;">${paragraphHtml(section.body)}</div>
                    </div>`
                  )
                  .join("")}
                ${
                  action
                    ? `<p style="margin:26px 0 0;"><a href="${escapeHtml(action.href)}" style="display:inline-block;background:#3665f3;color:#ffffff;text-decoration:none;font-weight:800;border-radius:999px;padding:13px 22px;">${escapeHtml(action.label)}</a></p>`
                    : ""
                }
              </td>
            </tr>
            <tr>
              <td style="padding:18px 30px;background:#fafafa;border-top:1px solid #eeeeee;color:#6b6f76;font-size:12px;line-height:1.5;">
                You received this email because you use ${escapeHtml(appConfig.name)} marketplace features.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
