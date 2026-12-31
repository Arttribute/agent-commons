import { libraryCue } from './meeting-library-cues';
import { liveAssets, meetingAssets } from './meeting-library';
import { MEETING_FILES, renderMeetingPage, type MeetingFiles } from './meeting-document';
import { workspaceSecret } from './meeting-tools';
import { BadRequestException, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { IncomingHttpHeaders } from 'node:http';
import { ComputerService } from '~/computer/computer.service';
import { meetingComputer, cloudSlide } from './meeting-computer';
import { DatabaseService } from '~/modules/database';
import { EncryptionService } from '~/modules/encryption';
import { McpServerService } from './mcp-server.service';
import { meetingCue, presentationPlan, validSignature } from './meeting-cues';
import { presentationImage } from './meeting-presentation';
import { providerJson } from './provider-json';
import { runMeeting } from './meeting-client';
import type { MeetingConnection } from './meeting-tools';

type Sealed = ReturnType<EncryptionService['encrypt']>;
type Job = {
  bot_id: string; server_id: string; target: number; shown: number;
  use_library: boolean; asset_id: string | null; last_cue: number; walk: boolean;
  frame: Sealed | null; seconds: number | null; expired: boolean;
};
const botIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

@Injectable()
export class MeetingPlaybackService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MeetingPlaybackService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly encryption: EncryptionService,
    private readonly servers: McpServerService,
    private readonly computers: ComputerService,
    @Inject(MEETING_FILES) private readonly files: MeetingFiles,
  ) {}

  private open({ encryptedValue, iv, tag }: Sealed) {
    return this.encryption.decrypt(encryptedValue, iv, tag);
  }

  async cloud(config: MeetingConnection) {
    const assigned = await meetingComputer(this.computers, config).catch(() => undefined);
    return assigned && { ready: assigned.ready, autoWake: assigned.autoWake };
  }

  async allowed(serverId: string) {
    const [row] = await this.db.execute(sql`select 1 from mcp_tool where server_id=${serverId}
      and tool_name in ('agc_recall_present','agc_recall_stop') and is_active and approval_mode='request'
      having count(distinct tool_name) = 2`);
    return !!row;
  }

  // The per-call grant covers only the explicitly reviewed pixels. Prepare
  // every image before making a billable request or scheduling a bot.
  async prepare(serverId: string, config: MeetingConnection, input: unknown) {
    const plan = presentationPlan(input);
    if (config.provider !== 'recall' || !await this.allowed(serverId)) {
      throw new BadRequestException('Enable presentation and stop sharing reviews first.');
    }
    const frames: Sealed[] = [];
    const secret = plan.control === 'auto' ? undefined : plan.verificationSecret ?? config.verificationSecret;
    if (plan.library) {
      if (!config.agentId || !workspaceSecret(secret)) throw new BadRequestException('Check Recall verification settings.');
    } else if (plan.computer) {
      const assigned = await meetingComputer(this.computers, config);
      if (!assigned || (plan.computer.wakeOnce && !assigned.autoWake) || (!assigned.ready && !plan.computer.wakeOnce)) {
        throw new BadRequestException('Check the assigned agent computer, file access and wake settings.');
      }
      const ref = JSON.stringify({ computerId: assigned.computerId, deck: plan.computer.deck });
      for (let i = 0; i < plan.computer.count; i++) frames.push(this.encryption.encrypt(ref));
    } else {
      for (const jpeg of plan.frames) {
        const frame = await presentationImage({ jpeg, shareConsent: true });
        frames.push(this.encryption.encrypt(frame.b64_data));
      }
    }
    const sealed = plan.control === 'auto' ? null : this.encryption.encrypt(
      JSON.stringify({ secret, name: config.botName, ...(plan.library && { owner: config.linkedBy, agent: config.agentId }) }));
    return async (botId: string, start: number, limited: boolean) => {
      if (!botIdPattern.test(botId)) throw new Error('No Recall bot identity');
      const expires = new Date(start + (limited ? 900_000 : 3600_000)).toISOString();
      const auto = plan.control === 'auto';
      await this.db.execute(sql`insert into meeting_presentation
        (bot_id,server_id,control,frame_count,encrypted_frames,encrypted_secret,seconds,target,run_at,expires_at,can_wake,use_library)
        values (${botId},${serverId},${plan.control},${plan.library ? 100 : frames.length},${JSON.stringify(frames)}::jsonb,
          ${sealed ? JSON.stringify(sealed) : null}::jsonb,${auto ? plan.seconds : null},${auto ? 0 : -1},
          ${auto ? new Date(start).toISOString() : null},${expires},${plan.computer?.wakeOnce === true},${plan.library === true})`);
    };
  }

  async revoke(serverId: string) {
    await this.db.execute(sql`update meeting_presentation set expires_at=now()
      where server_id=${serverId} and expires_at > now()`);
    void this.sweep();
  }

  async forget(serverId: string, botId: string) {
    if (!botIdPattern.test(botId)) return;
    await this.db.execute(sql`delete from meeting_presentation where server_id=${serverId} and bot_id=${botId}`);
  }

  async event(headers: IncomingHttpHeaders, raw: Buffer, body: any) {
    const id = body?.data?.bot?.id;
    if (body?.event !== 'transcript.data' || typeof id !== 'string' || !botIdPattern.test(id) ||
        !raw?.length || raw.length > 128_000 || !headers['webhook-signature']) return;
    const [row] = await this.db.execute<{ encrypted_secret: Sealed; control: string; shown: number; frame_count: number; use_library: boolean; asset_id: string | null }>(
      sql`select encrypted_secret,control,shown,frame_count,use_library,asset_id from meeting_presentation
        where bot_id=${id} and encrypted_secret is not null and expires_at > now()`);
    if (!row) return;
    const { secret, name, owner, agent } = JSON.parse(this.open(row.encrypted_secret));
    if (!validSignature(headers, raw, secret)) return;
    if (row.use_library) {
      if (!owner || !agent || row.control !== 'host' || body.data.data?.participant?.is_host !== true) return;
      const grants = await meetingAssets(this.db, owner, agent);
      const cue = libraryCue(name, body.data.data, grants, row.asset_id, row.shown);
      if (!cue) return;
      const changed = await this.db.execute(sql`update meeting_presentation set target=${cue.target},
        asset_id=${cue.assetId},walk=${cue.walk},last_cue=${cue.time},run_at=now()
        where bot_id=${id} and last_cue < ${cue.time} and expires_at > now()
        and (shown=${row.shown} or ${cue.target}=-1) returning 1`);
      if (changed.length) void this.sweep();
      return;
    }
    const cue = meetingCue(name, row.control, body.data.data, row.shown, row.frame_count);
    if (!cue) return;
    // Final transcript time is monotonic within one recording. Retries and
    // out-of-order utterances cannot advance the deck twice, even on replicas.
    const changed = await this.db.execute(sql`update meeting_presentation
      set target=${cue.target},last_cue=${cue.time},run_at=now()
      where bot_id=${id} and last_cue < ${cue.time} and expires_at > now()
        and (shown=${row.shown} or ${cue.target}=-1) returning 1`);
    if (changed.length) void this.sweep();
  }

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep(), 4000);
    this.timer.unref?.();
  }
  onModuleDestroy() { clearInterval(this.timer); }

  async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      // Clear a displayed item promptly even if nobody speaks again.
      await this.db.execute(sql`update meeting_presentation p set target=-1,asset_id=null,walk=false,run_at=now()
        where p.use_library and p.display_id is not null and (p.target >= 0 or p.run_at > now())
          and not exists (select 1 from ${liveAssets} and g.grant_id=p.display_id)`);
      const jobs = await this.db.execute<Job>(sql`
        with due as (select bot_id from meeting_presentation
          where (run_at <= now() or expires_at <= now()) and (lease_until is null or lease_until <= now())
          order by run_at nulls last limit 6 for update skip locked)
        update meeting_presentation p set lease_until = now() + interval '60 seconds'
        from due where p.bot_id=due.bot_id
        returning p.bot_id,p.server_id,p.target,p.shown,p.seconds,p.use_library,p.asset_id,p.last_cue,p.walk,p.expires_at <= now() as expired,
          case when p.target >= 0 and p.expires_at > now() then p.encrypted_frames -> p.target end as frame`);
      await Promise.all(jobs.map(job => this.play(job).catch(() => {
        this.logger.warn('Could not confirm presentation. Will retry after lease expiry.');
      })));
    } catch { this.logger.warn('Meeting presentation queue unavailable.'); }
    finally { this.running = false; }
  }

  private async play(job: Job) {
    const { bot_id: id, server_id: serverId, target, shown } = job;
    const end = () => this.forget(serverId, id);
    if (job.expired && shown < 0) return end();
    const server = await this.servers.record(serverId);
    // Re-check ownership, active permissions, bot identity and admission at
    // dispatch. Never accept a new URL, file or arbitrary text from a webhook.
    const config = await this.servers.meetingAccount(server).catch(() => null);
    if (!config || config.provider !== 'recall') return end();
    const endpoint = `https://${config.region}.recall.ai/api/v1/bot/${id}/`;
    const auth = { Authorization: 'Token ' + config.apiKey };
    const stop = () => runMeeting(config, serverId, 'agc_recall_stop', { meetingId: id });
    if (job.expired || server.status !== 'connected' || !await this.allowed(serverId)) {
      await end();
      if (shown >= 0) await stop();
      return;
    }
    const bot = await providerJson(endpoint, auth);
    const status = bot.status_changes?.at(-1)?.code;
    if (bot.id !== id || bot.metadata?.agent_commons !== serverId ||
        ['done','fatal','call_ended','recording_done'].includes(status)) return end();
    if (target !== -1 && status !== 'in_call_recording') {
      await this.db.execute(sql`update meeting_presentation set lease_until=null,run_at=now()+interval '7 seconds' where bot_id=${id}`);
      return;
    }
    const [current] = await this.db.execute(sql`select 1 from meeting_presentation
      where bot_id=${id} and target=${target} and expires_at > now()`);
    if (!current) {
      await this.db.execute(sql`update meeting_presentation set lease_until=null where bot_id=${id}`);
      return;
    }
    if (job.use_library) return this.playLibrary(job, config, endpoint, auth, stop);
    if (target < 0) {
      if (shown >= 0) await stop();
      if (job.seconds) return end();
    } else {
      if (!job.frame) return end();
      const source = this.open(job.frame);
      const output = source.startsWith('{') ? await cloudSlide(this.computers, config, JSON.parse(source), target + 1, async () => {
        const claim = await this.db.execute(sql`update meeting_presentation set can_wake=false
          where bot_id=${id} and can_wake and expires_at > now() and target=${target} returning 1`);
        return !!claim.length;
      }) : { kind: 'jpeg', b64_data: source };
      if (!output) {
        await end();
        if (shown >= 0) await stop();
        return;
      }
      // A cloud read may complete after a stop, expiry, transfer or revocation.
      const [active] = await this.db.execute(sql`select 1 from meeting_presentation
        where bot_id=${id} and target=${target} and expires_at > now()`);
      if (!active || !await this.allowed(serverId)) {
        await this.db.execute(sql`update meeting_presentation set lease_until=null where bot_id=${id}`);
        return;
      }
      const currentServer = await this.servers.record(serverId);
      if (currentServer.status !== 'connected' ||
          (await this.servers.meetingAccount(currentServer)).linkedBy !== config.linkedBy) return end();
      await providerJson(endpoint + 'output_screenshare/', auth, output);
    }
    // A stop cue can arrive during dispatch. Keep it queued. If the grant
    // was removed while a frame was in flight, clear the screen immediately.
    const kept = await this.db.execute(sql`update meeting_presentation set lease_until=null,shown=${target},
      run_at=case when seconds is not null then now()+seconds * interval '1 second'
        when target <> ${target} then now() else null end,
      target=case when seconds is null then target when target+1 < frame_count then target+1 else -1 end
      where bot_id=${id} returning 1`);
    if (!kept.length && target >= 0) await stop();
  }

  private async playLibrary(job: Job, config: MeetingConnection, endpoint: string, auth: Record<string,string>,
    stop: () => Promise<unknown>) {
    const { bot_id: id, server_id: server, asset_id: grantId, last_cue: revision, target, shown } = job;
    const release = () => this.db.execute(sql`update meeting_presentation set lease_until=null where bot_id=${id}`);
    const reset = async () => {
      if (shown >= 0) await stop();
      await this.db.execute(sql`update meeting_presentation set shown=-1,display_id=null,lease_until=null,
        run_at=case when last_cue=${revision} then null else now() end,
        target=case when last_cue=${revision} then -1 else target end,
        asset_id=case when last_cue=${revision} then null else asset_id end where bot_id=${id}`);
    };
    if (!config.agentId || !grantId || target < 0) return reset();
    const page = target + 1;
    const [asset] = await meetingAssets(this.db, config.linkedBy, config.agentId, grantId);
    if (!asset || page < asset.firstPage || page > asset.lastPage) return reset();
    const rendered = await this.files.meetingSource(asset.itemId, config.linkedBy, asset.version, page)
      .then(source => source && renderMeetingPage(source, page)).catch(() => undefined);
    if (!rendered) return reset();
    const [valid] = await this.db.execute(sql`select 1 from meeting_presentation p
      where p.bot_id=${id} and p.last_cue=${revision} and p.target=${target} and p.expires_at>now()
      and exists (select 1 from ${liveAssets} and g.grant_id=${grantId} and g.agent_id=${config.agentId}
        and g.owner_id=${config.linkedBy})`);
    if (!valid) {
      const [changed] = await this.db.execute(sql`select 1 from meeting_presentation
        where bot_id=${id} and (last_cue<>${revision} or target<>${target} or expires_at<=now())`);
      if (changed) return void await release();
      return reset();
    }
    const current = await this.servers.record(server);
    if (current.status !== 'connected' || !await this.allowed(server) ||
        (await this.servers.meetingAccount(current)).linkedBy !== config.linkedBy) return reset();
    await providerJson(endpoint + 'output_screenshare/', auth, rendered.output);
    const next = page < Math.min(rendered.count, asset.lastPage) ? target + 1 : -1;
    const kept = await this.db.execute(sql`update meeting_presentation set shown=${target}, display_id=${grantId},
      lease_until=null, run_at=case when last_cue<>${revision} then now() when walk then now()+interval '30 seconds' else null end,
      target=case when last_cue=${revision} and walk then ${next} else target end where bot_id=${id} returning 1`);
    if (!kept.length) await stop();
  }
}
