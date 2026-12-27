import { Command } from 'commander';
import type { RequestLog, StatsRange } from '@agent-commons/sdk';
import { makeClient } from '../config.js';
import { consoleUrl, findProject } from '../setup.js';
import { c, detail, jsonOut, printError, section, spin, table } from '../ui.js';

const time = (ms: number) => (ms < 1_000 ? `${ms} ms` : `${(ms / 1_000).toFixed(2)} s`);
const clock = (at: string) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const paint = (status: number) => (status >= 500 ? c.error : status >= 400 ? c.warn : c.success)(String(status));

async function projectId(asked?: string) {
  const project = await findProject(process.cwd(), asked);
  if (!project) throw new Error('No project was found. Run `agc init` first.');
  return project.id;
}
const line = (row: RequestLog) =>
  `  ${c.dim(clock(row.createdAt))}  ${paint(row.statusCode)}  ${row.method.padEnd(6)} ${row.path}  ${c.dim(time(row.durationMs))}` +
  (row.errorMessage ? `\n    ${c.warn(row.errorMessage)}  ${c.dim(row.requestId)}` : '');

export function requestsCommand(): Command {
  const command = new Command('requests')
    .description('See the requests your app makes, newest first')
    .argument('[requestId]', 'Show one request')
    .option('--project <id>', 'Project (defaults to this folder’s)')
    .option('--status <status>', 'error, 4xx, 5xx or one code such as 429')
    .option('--path <prefix>', 'Start of the path, such as /v1/agents')
    .option('--search <text>', 'Part of a path or error message')
    .option('--source <source>', 'api or playground')
    .option('--since <minutes>', 'Only the last few minutes')
    .option('--limit <n>', 'How many, up to 100', '20')
    .option('--follow', 'Keep watching for new requests')
    .option('--json', 'Output as JSON')
    .action(async (requestId: string | undefined, options) => {
      try {
        const project = await projectId(options.project);
        const developer = makeClient().developer;
        if (requestId) {
          const row = (await developer.log(project, requestId)).data;
          if (options.json) return jsonOut(row);
          console.log(`\n${line(row)}\n`);
          detail([
            ['Request ID', row.requestId], ['Error type', row.errorType ?? undefined], ['First byte', row.firstByteMs === null ? undefined : time(row.firstByteMs)],
            ['Size', row.responseBytes === null ? undefined : `${row.responseBytes} bytes`], ['Key', row.keyName ?? undefined], ['Console', `${consoleUrl('/logs', project)}&request=${row.requestId}`],
          ]);
          return console.log();
        }
        const filters = {
          status: options.status, path: options.path, q: options.search, source: options.source, limit: Number(options.limit) || 20,
          from: options.since ? new Date(Date.now() - Number(options.since) * 60_000).toISOString() : undefined,
        };
        const { requests } = (await developer.logs(project, filters)).data;
        if (options.json && !options.follow) return jsonOut(requests);
        const print = (rows: RequestLog[]) => rows.forEach((row) => console.log(options.json ? JSON.stringify(row) : line(row)));
        if (!requests.length && !options.json) console.log(c.dim(`\n  No requests yet. They show up here a few seconds after your app makes them.`));
        print([...requests].reverse());
        if (!options.follow) return console.log(c.dim(`\n  ${consoleUrl('/logs', project)}\n`));
        // Rows can land a little out of order, so the overlap is read again and known ones are skipped.
        const seen = new Set(requests.map((row) => row.id));
        let from = requests[0]?.createdAt ?? new Date().toISOString();
        for (;;) {
          await new Promise((resolve) => setTimeout(resolve, 4_000));
          const next = (await developer.logs(project, { ...filters, from: new Date(Date.parse(from) - 15_000).toISOString(), limit: 100 })).data.requests.filter((row) => !seen.has(row.id));
          next.forEach((row) => seen.add(row.id));
          if (next[0]) from = next[0].createdAt;
          print(next.reverse());
        }
      } catch (error) {
        printError(error);
        process.exitCode = 1;
      }
    });

  command
    .command('stats')
    .description('Totals, response times, busiest endpoints and errors')
    .option('--project <id>', 'Project (defaults to this folder’s)')
    .option('--range <range>', '1h, 24h, 7d, 30d or 90d', '24h')
    .option('--json', 'Output as JSON')
    .action(async (_options, self: Command) => {
      // The parent has the same flags, so commander may hand them to it.
      const options = self.optsWithGlobals();
      const waiting = options.json || !process.stdout.isTTY ? undefined : spin('Reading statistics…');
      try {
        const project = await projectId(options.project);
        const stats = (await makeClient().developer.stats(project, options.range as StatsRange)).data;
        waiting?.stop();
        if (options.json) return jsonOut(stats);
        const failed = stats.totals.clientErrors + stats.totals.serverErrors;
        section(`Last ${stats.range}`);
        detail([
          ['Requests', String(stats.totals.requests)],
          ['Failed', `${failed}${stats.totals.requests ? ` (${((failed / stats.totals.requests) * 100).toFixed(1)}%)` : ''}`],
          ['Median', time(stats.totals.p50)], ['95th percentile', time(stats.totals.p95)],
        ]);
        if (stats.endpoints.length) {
          section('Endpoints');
          table(stats.endpoints.slice(0, 10).map((row) => ({ Endpoint: `${row.method} ${row.path}`, Requests: String(row.requests), Failed: String(row.clientErrors + row.serverErrors), Median: time(row.p50) })), ['Endpoint', 'Requests', 'Failed', 'Median']);
        }
        if (stats.errors.length) {
          section('Errors');
          table(stats.errors.slice(0, 10).map((row) => ({ Status: String(row.statusCode), Times: String(row.requests), Message: (row.message ?? row.type ?? '').slice(0, 90) })), ['Status', 'Times', 'Message']);
        }
        console.log();
      } catch (error) {
        waiting?.stop();
        printError(error);
        process.exitCode = 1;
      }
    });
  return command;
}
