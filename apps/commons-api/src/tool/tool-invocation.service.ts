import { needsReview, requiresPrivateReview } from '~/oauth/connector-policy';
import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { safeFetch } from '~/utils/safe-fetch';
import { OAuthTokenInjectionService } from '~/oauth/oauth-token-injection.service';

/** The `apiSpec` shape shared by DB, space, and app-integration tools. */
export interface DynamicToolApiSpec {
  method: string;
  baseUrl: string;
  path: string;
  headers?: Record<string, string>;
  queryParams?: Record<string, string>;
  bodyTemplate?: any;
  bodyTransform?: string;
  authType?: string;
  oauthProviderKey?: string;
  oauthScopes?: string[];
  requiresConfirmation?: boolean;
}

export interface DynamicInvocationContext {
  /** Wallet address of the user who started the conversation/session. */
  sessionInitiator?: string;
  expectedConnectionId?: string;
  /** Set by the server from a stored automatic grant or a single-use approval. */
  approved?: boolean;
  /** Set only by ConnectorReviewService after consumption of a stored review. */
  privateReview?: boolean;
}

/**
 * Single source of truth for executing a tool's `apiSpec` against an external
 * API — OAuth token injection, named body transforms (e.g. Gmail's base64url
 * RFC822 `raw`), SSRF-guarded fetch, and upstream error surfacing.
 *
 * Both the agent runtime (AgentToolsController) and the workflow executor use
 * this so app-integration nodes (Gmail, Calendar, GitHub, …) behave identically
 * whether an agent calls the tool or a workflow step runs it.
 */
@Injectable()
export class ToolInvocationService {
  private readonly logger = new Logger(ToolInvocationService.name);

  constructor(
    private readonly oauthTokenInjection: OAuthTokenInjectionService,
  ) {}

  async invokeDynamicTool(
    apiSpec: DynamicToolApiSpec,
    parsedArgs: Record<string, any>,
    context: DynamicInvocationContext = {},
  ): Promise<any> {
    const { method, baseUrl, path, headers, queryParams, bodyTemplate } =
      apiSpec;

    const oauth = apiSpec.authType === 'oauth2';
    if (oauth && !apiSpec.oauthProviderKey) throw new BadRequestException('Missing provider.');
    if (oauth && ['x', 'twitter', 'instagram'].includes(apiSpec.oauthProviderKey ?? '') && needsReview(apiSpec)) {
      throw new ForbiddenException('Use the agent’s social account and review the labeled post before publishing.');
    }
    if (oauth && requiresPrivateReview(apiSpec.oauthProviderKey) &&
        (context.privateReview !== true || context.approved !== true || !context.expectedConnectionId)) {
      throw new ForbiddenException('Approve this Google action in a private agent chat.');
    }
    if ((oauth ? needsReview(apiSpec) : apiSpec.requiresConfirmation) &&
        !(oauth ? context.approved === true : parsedArgs.confirmed === true)) {
      throw new BadRequestException('This action requires explicit user confirmation in Agent Commons.');
    }

    // Fail fast when a required PATH template argument is missing — substituting
    // an empty segment (e.g. "/messages/{id}" → "/messages/") silently hits the
    // wrong endpoint. Query params are exempt: an omitted query value is valid.
    this.assertPathTemplateInputs(path, parsedArgs);

    // 1) Build the URL. Path segments are URI-encoded during substitution;
    // query values are substituted raw because URLSearchParams encodes them
    // itself (encoding twice mangles RFC3339 timestamps and reserved chars).
    let finalUrl = `${baseUrl}${this.replaceTemplate(path, parsedArgs, { encode: true })}`;
    const url = new URL(finalUrl);
    if (queryParams) {
      for (const [k, v] of Object.entries(queryParams)) {
        const value = this.replaceTemplate(v, parsedArgs, { encode: false });
        if (value !== '') url.searchParams.set(k, value);
      }
    }
    if (oauth && apiSpec.oauthProviderKey === 'canva' && path === '/rest/v1/designs' && method.toUpperCase() === 'GET') {
      if (typeof parsedArgs.query !== 'string' || !parsedArgs.query.trim() || parsedArgs.query.length > 255) {
        throw new BadRequestException('Enter a Canva search term of up to 255 characters.');
      }
    }
    const google = oauth && apiSpec.oauthProviderKey === 'google_workspace';
    const message = google && path === '/gmail/v1/users/me/messages/{messageId}';
    if (google && method.toUpperCase() === 'GET') {
      if (['/gmail/v1/users/me/messages', '/drive/v3/files'].includes(path) && !url.searchParams.get('q')?.trim()) {
        throw new BadRequestException('Specify a search query.');
      }
      for (const key of ['maxResults', 'pageSize']) {
        if (queryParams?.[key]) {
          const limit = Number(url.searchParams.get(key));
          url.searchParams.set(key, String(Number.isInteger(limit) && limit > 0 ? Math.min(50, limit) : 10));
        }
      }
      if (message) {
        url.searchParams.set('format', parsedArgs.format === 'full' ? 'full' : 'metadata');
      }
    }
    finalUrl = url.toString();

    // 2) Build request body for non-GET.
    let requestBody: any = undefined;
    const methodUpper = method.toUpperCase();
    if (['POST', 'PUT', 'PATCH'].includes(methodUpper)) {
      if (apiSpec.bodyTransform) {
        requestBody = this.applyBodyTransform(apiSpec.bodyTransform, parsedArgs);
      } else if (bodyTemplate) {
        requestBody = this.buildBodyFromTemplate(bodyTemplate, parsedArgs);
      } else if (parsedArgs && Object.keys(parsedArgs).length > 0) {
        requestBody = parsedArgs;
      }
    }

    let httpRequest: {
      url: string;
      method: string;
      headers: Record<string, string>;
      body?: any;
    } = { url: finalUrl, method, headers: oauth && requestBody ? { ...headers, 'Content-Type': 'application/json' } : headers ?? {}, body: requestBody };

    // 3) Inject OAuth token if required.
    if (apiSpec.authType === 'oauth2' && apiSpec.oauthProviderKey) {
      try {
        httpRequest = await this.oauthTokenInjection.injectOAuthToken({
          toolConfig: apiSpec,
          sessionInitiator: context.sessionInitiator,
          expectedConnectionId: context.expectedConnectionId,
          httpRequest,
        });
      } catch {
        throw new BadRequestException('Check the connected account and permissions in Studio → Tools.');
      }
    }

    // 4) Execute (SSRF-guarded: URL is user-controlled and we inject tokens).
    const response = await safeFetch(httpRequest.url, {
      ...(oauth ? { redirect: 'error' as const } : {}),
      method: httpRequest.method,
      headers: httpRequest.headers,
      body: httpRequest.body ? JSON.stringify(httpRequest.body) : undefined,
    });

    if (!response.ok) {
      if (oauth) {
        throw new BadRequestException(`The app rejected the request (${response.status}). Check account permissions and inputs.`);
      }
      const detail = await this.extractUpstreamError(response);
      if (response.status === 401 || response.status === 403) {
        throw new BadRequestException(
          `Upstream API rejected the request (${response.status}): ${detail}. ` +
            `The connected ${apiSpec.oauthProviderKey ?? 'API'} account is likely missing the required scopes — ` +
            `the user should reconnect the provider and grant the needed permissions.`,
        );
      }
      throw new BadRequestException(
        `Upstream API error (${response.status} ${response.statusText}): ${detail}`,
      );
    }
    if (response.status === 204) return { success: true };
    const data = await response.json();
    const payload = data as Record<string, unknown> | null;
    if (oauth && apiSpec.oauthProviderKey === 'slack') {
      // Slack also reports failed writes as HTTP 200 with ok=false.
      if (payload?.ok !== true) throw new BadRequestException('Slack rejected the request. Check the channel and bot permissions.');
      if (path === '/api/conversations.list') {
        if (!Array.isArray(payload.channels)) throw new BadRequestException('Slack did not return a channel list.');
        return { channels: payload.channels.slice(0, 50)
          .filter((channel) => typeof channel?.id === 'string' && typeof channel.name === 'string')
          .map(({ id, name }) => ({ id, name })) };
      }
      if (path === '/api/chat.postMessage') return { posted: true, channel: parsedArgs.channel };
    }
    if (oauth && apiSpec.oauthProviderKey === 'canva' && path === '/rest/v1/designs') {
      // Do not forward signed preview URLs, edit links, member details or pagination tokens.
      const design = (value: unknown) => {
        const row = value as Record<string, unknown> | null;
        if (typeof row?.id !== 'string' || !row.id) throw new BadRequestException('Canva did not return a design ID.');
        return { id: row.id, title: typeof row.title === 'string' ? row.title : undefined };
      };
      if (methodUpper === 'GET') {
        if (!Array.isArray(payload?.items)) throw new BadRequestException('Canva did not return a design list.');
        return { designs: payload.items.map(design) };
      }
      return { design: design(payload?.design) };
    }
    return message ? gmailMessage(data, parsedArgs.format === 'full') : data;
  }

  /** Pull a human-readable error message out of an upstream API response. */
  private async extractUpstreamError(response: Response): Promise<string> {
    try {
      const text = await response.text();
      try {
        const parsed = JSON.parse(text);
        return (
          parsed?.error?.message ??
          parsed?.error_description ??
          (typeof parsed?.error === 'string' ? parsed.error : undefined) ??
          parsed?.message ??
          text.slice(0, 500)
        );
      } catch {
        return text.slice(0, 500) || response.statusText;
      }
    } catch {
      return response.statusText;
    }
  }

  /**
   * Named body transforms for tools whose request body cannot be expressed as a
   * JSON template (e.g. Gmail's base64url RFC822 `raw` message).
   */
  applyBodyTransform(transform: string, args: Record<string, any>): any {
    switch (transform) {
      case 'hubspotContactNote': {
        const contactId = String(args.contactId ?? '');
        const note = String(args.note ?? '');
        if (!/^\d+$/.test(contactId) || !note.trim() || note.length > 8000) throw new BadRequestException('Provide a valid HubSpot contact ID and a note between 1 and 8,000 characters.');
        const escaped = note.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
        return { properties: { hs_timestamp: new Date().toISOString(), hs_note_body: escaped }, associations: [{ to: { id: contactId }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }] }] };
      }
      case 'gmailRawMessage': {
        const to = String(args.to ?? '').trim();
        const subject = String(args.subject ?? '');
        const body = String(args.body ?? '');
        if (!to || [args.to, args.cc, args.bcc].some((field) =>
          field != null && (typeof field !== 'string' || /[\r\n\0]/.test(field)))) {
          throw new BadRequestException(
            'Provide valid, single-line Gmail recipients',
          );
        }
        const headers = [
          `To: ${to}`,
          args.cc ? `Cc: ${String(args.cc)}` : null,
          args.bcc ? `Bcc: ${String(args.bcc)}` : null,
          `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
          'MIME-Version: 1.0',
          'Content-Type: text/plain; charset="UTF-8"',
          'Content-Transfer-Encoding: 7bit',
        ].filter(Boolean);
        const rfc822 = `${headers.join('\r\n')}\r\n\r\n${body}`;
        const raw = Buffer.from(rfc822, 'utf8')
          .toString('base64')
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '');
        return { raw };
      }
      case 'slackChannelMessage': {
        if (typeof args.channel !== 'string' || !/^C[A-Z0-9]{8,31}$/.test(args.channel)) {
          throw new BadRequestException('Choose a Slack channel by ID.');
        }
        if (typeof args.text !== 'string' || !args.text.trim() || args.text.length > 4000) {
          throw new BadRequestException('Enter a Slack message of up to 4,000 characters.');
        }
        // No automatic mentions, link previews, substituted blocks or sender overrides.
        const text = args.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return { channel: args.channel, text, mrkdwn: false, parse: 'none', unfurl_links: false, unfurl_media: false };
      }
      case 'canvaBlankDesign': {
        if (!['doc', 'presentation', 'whiteboard'].includes(args.preset) ||
            typeof args.title !== 'string' || !args.title.trim() || args.title.length > 255) {
          throw new BadRequestException('Choose a Canva preset and a title of up to 255 characters.');
        }
        return { type: 'type_and_asset', design_type: { type: 'preset', name: args.preset }, title: args.title };
      }
      case 'xCreatePost': {
        const text = String(args.text ?? '').trim();
        if (!text) throw new BadRequestException('Post text is required');
        if (text.length > 25_000) {
          throw new BadRequestException('Post text is too long');
        }
        const replyToPostId = String(args.replyToPostId ?? '').trim();
        const quotePostId = String(args.quotePostId ?? '').trim();
        if (replyToPostId && quotePostId) {
          throw new BadRequestException(
            'A post cannot be both a reply and a quote; provide only one target',
          );
        }
        return {
          text,
          ...(replyToPostId
            ? { reply: { in_reply_to_tweet_id: replyToPostId } }
            : {}),
          ...(quotePostId ? { quote_tweet_id: quotePostId } : {}),
        };
      }
      default:
        throw new BadRequestException(`Unknown bodyTransform "${transform}"`);
    }
  }

  /** Throw a clear error if any {placeholder} in a path has no argument. */
  private assertPathTemplateInputs(
    template: string,
    args: Record<string, any>,
  ): void {
    const missing = Array.from(template.matchAll(/\{([^}]+)\}/g))
      .map((match) => match[1])
      .filter(
        (key) =>
          args[key] === undefined || args[key] === null || args[key] === '',
      );
    if (missing.length) {
      throw new BadRequestException(
        `Missing required dynamic API parameter${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`,
      );
    }
  }

  replaceTemplate(
    template: string,
    args: Record<string, any>,
    options: { encode: boolean } = { encode: true },
  ): string {
    return template.replace(/\{([^}]+)\}/g, (_match, key) => {
      const value = args[key];
      if (value === undefined || value === null) return '';
      if (options.encode && ['.', '..'].includes(String(value))) {
        throw new BadRequestException('Invalid path parameter.');
      }
      return options.encode
        ? encodeURIComponent(String(value))
        : String(value);
    });
  }

  /** Recursively replace {placeholders} in a JSON template object. */
  buildBodyFromTemplate(template: any, args: Record<string, any>): any {
    if (Array.isArray(template)) {
      return template.map((elem) => this.buildBodyFromTemplate(elem, args));
    } else if (template && typeof template === 'object') {
      const result: any = {};
      for (const [key, val] of Object.entries(template)) {
        result[key] = this.buildBodyFromTemplate(val, args);
      }
      return result;
    } else if (typeof template === 'string') {
      const matched = template.match(/^\{(.+)\}$/);
      if (matched) return args[matched[1]];
      return template;
    }
    return template;
  }
}

// Strip delivery headers, authentication traces, raw MIME and attachments.
// Only an explicit full read includes the plain text part of a message.
export function gmailMessage(data: any, full: boolean) {
  const headers = (data.payload?.headers ?? [])
    .filter((header: any) => /^(from|to|date|subject)$/i.test(header.name))
    .map(({ name, value }: any) => ({ name, value }));
  function plain(part: any, depth = 0): string | undefined {
    if (!part || depth > 8 || part.filename || part.body?.attachmentId) return;
    if (part.mimeType === 'text/plain' && typeof part.body?.data === 'string') {
      return Buffer.from(part.body.data.slice(0, 32000), 'base64url').toString('utf8');
    }
    if (part.mimeType?.startsWith('multipart/')) {
      for (const child of part.parts ?? []) {
        const text = plain(child, depth + 1);
        if (text) return text;
      }
    }
  }
  return { id: data.id, headers, ...(full && { text: plain(data.payload) ?? data.snippet }) };
}
