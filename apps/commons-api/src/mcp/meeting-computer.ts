import { BadRequestException } from '@nestjs/common';
import type { ComputerService } from '~/computer/computer.service';
import { presentationImage } from './meeting-presentation';
import type { MeetingConnection } from './meeting-tools';

export type CloudDeck = { deck: string; count: number; allowUpdates: true; wakeOnce?: true };

export function cloudDeck(input: unknown): CloudDeck {
  const invalid = () => new BadRequestException('Choose a meeting folder and allow public updates.');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const { deck, count, allowUpdates, wakeOnce, ...extra } = input as Record<string, unknown>;
  if (typeof deck !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(deck) ||
      typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 12 ||
      allowUpdates !== true || (wakeOnce !== undefined && wakeOnce !== true) || Object.keys(extra).length) throw invalid();
  return { deck, count, allowUpdates, ...(wakeOnce === true && { wakeOnce: true as const }) };
}

export async function meetingComputer(computers: ComputerService, config: MeetingConnection) {
  const agentId = config.agentId;
  if (!agentId || !config.linkedBy) return;
  await computers.assertComputerPlan(config.linkedBy);
  const assigned = await computers.getAssignedComputer(agentId);
  if (!assigned || assigned.agentId !== agentId || !assigned.canonical || assigned.provider !== 'commonos' ||
      assigned.ownerUserId !== config.linkedBy || assigned.status === 'terminated') return;
  const settings = await computers.getConfig(agentId);
  if (!settings.enabled || !settings.allowAgentStart || !settings.allowFilesystem || settings.provider !== 'commonos') return;
  return { agentId, computerId: assigned.computerId, autoWake: settings.autoStart,
    ready: ['running','idle'].includes(assigned.status) && !!assigned.commonOsAgentId };
}

// The room can select a page number only. The assigned CommonOS computer
// publishes a dedicated file for that exact deck and position. Never accept
// a file path, URL, browser session or terminal input from a participant.
export async function cloudSlide(computers: ComputerService, config: MeetingConnection,
  source: { deck: string; computerId: string }, page: number, wake: () => Promise<boolean>) {
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(source.deck) || !Number.isInteger(page) || page < 1 || page > 12) return;
  const assigned = await meetingComputer(computers, config);
  if (!assigned || assigned.computerId !== source.computerId) return;
  const { agentId, computerId } = assigned;
  if (!assigned.ready) {
    const machine = await computers.refreshForAgent(agentId, computerId);
    if (['provisioning','starting','restarting','resizing'].includes(machine.status)) throw new Error('Computer is starting');
    if (!['running','idle'].includes(machine.status)) {
      if (!assigned.autoWake || !await wake()) return;
      const running = await computers.startComputer({ agentId, actorType: 'agent', actorId: agentId, reason: 'Approved meeting presentation' });
      if (running.computerId !== computerId) return;
      if (!['running', 'idle'].includes(running.status)) throw new Error('Computer is starting');
    }
  }
  const path = `meetings/${source.deck}/slide-${page}.json`;
  const { content } = await computers.readFile({ agentId, computerId, path });
  if (!content || content.length > 1_710_000) return;
  let payload;
  try { payload = JSON.parse(content); } catch { return; }
  if (!payload || typeof payload !== 'object') return;
  const { audience, deck, slide, jpeg, ...extra } = payload;
  if (audience !== 'meeting' || deck !== source.deck || slide !== page || Object.keys(extra).length) return;
  return presentationImage({ jpeg, shareConsent: true });
}
