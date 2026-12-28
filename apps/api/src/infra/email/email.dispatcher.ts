import type { AppConfig } from '../../config/env.js';
import {
  NoopEmailDispatcher,
  type EmailDispatcher,
} from '../../modules/auth/auth.service.js';

/**
 * Production HTTP/Webhook transactional email dispatcher (compatible with Postmark, Resend,
 * AWS SES HTTP gateways, or internal mail relays). Zero external npm dependencies.
 */
export class WebhookEmailDispatcher implements EmailDispatcher {
  constructor(
    private readonly webhookUrl: string,
    private readonly apiKey: string | undefined,
    private readonly fromAddress: string,
    private readonly appBaseUrl: string
  ) {}

  private async postEmail(payload: {
    to: string;
    subject: string;
    text: string;
    template: string;
    variables: Record<string, string>;
  }): Promise<void> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (this.apiKey) {
      headers['Authorization'] = `Bearer ${this.apiKey}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(this.webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          from: this.fromAddress,
          ...payload,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Email gateway returned HTTP ${res.status}`);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async sendPasswordReset(params: {
    to: string;
    token: string;
    expiresAt: Date;
  }): Promise<void> {
    const resetLink = `${this.appBaseUrl.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(params.token)}`;
    await this.postEmail({
      to: params.to,
      subject: 'Password Reset Request — B2B Distribution Platform',
      text: `Use this link to reset your password (expires ${params.expiresAt.toISOString()}): ${resetLink}`,
      template: 'password_reset',
      variables: {
        resetLink,
        expiresAt: params.expiresAt.toISOString(),
      },
    });
  }

  async sendInvitation(params: {
    to: string;
    token: string;
    role: string;
    tenantName: string;
    expiresAt: Date;
  }): Promise<void> {
    const inviteLink = `${this.appBaseUrl.replace(/\/$/, '')}/accept-invite?token=${encodeURIComponent(params.token)}`;
    await this.postEmail({
      to: params.to,
      subject: `You're invited to ${params.tenantName} (${params.role})`,
      text: `You have been invited to join ${params.tenantName} as ${params.role}. Accept before ${params.expiresAt.toISOString()}: ${inviteLink}`,
      template: 'user_invitation',
      variables: {
        inviteLink,
        role: params.role,
        tenantName: params.tenantName,
        expiresAt: params.expiresAt.toISOString(),
      },
    });
  }
}

export function createEmailDispatcher(config: AppConfig): EmailDispatcher {
  if (config.EMAIL_WEBHOOK_URL) {
    return new WebhookEmailDispatcher(
      config.EMAIL_WEBHOOK_URL,
      config.EMAIL_API_KEY,
      config.EMAIL_FROM,
      config.APP_BASE_URL
    );
  }
  return new NoopEmailDispatcher();
}
