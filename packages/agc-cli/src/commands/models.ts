import { Command } from 'commander';
import type { CatalogModel } from '@agent-commons/sdk';
import { makeClient } from '../config.js';
import { c, detail, jsonOut, printError, section, spin } from '../ui.js';

const kinds: Record<string, string> = {
  text: 'Language', image: 'Image', video: 'Video', speech: 'Speech', transcription: 'Transcription', live: 'Live voice', music: 'Music', decisions: 'Checks',
};
const usd = (value: number) => `$${Number(value.toPrecision(4))}`;
const price = (model: CatalogModel) => {
  const find = (label: string) => model.prices.find((item) => item.label === label);
  const [input, output] = [find('Input'), find('Output')];
  if (input && output) return `${usd(input.usd)} in, ${usd(output.usd)} out per 1M tokens`;
  const [lowest, next] = model.prices.filter((item) => item.label !== 'Each reference image').sort((a, b) => a.usd - b.usd);
  const shown = find('Standard') ?? lowest;
  return shown ? `${next && shown === lowest ? 'from ' : ''}${usd(shown.usd)} per ${shown.unit}` : model.tier === 'free' ? 'free' : '';
};
const access = { ready: '', own_key: 'needs your own key', self_hosted: 'runs on your computer', unavailable: 'not available now' };

export function modelsCommand(): Command {
  const cmd = new Command('models').description('Browse every model: language, image, video, voice, music and checks');
  cmd
    .command('list', { isDefault: true })
    .alias('ls')
    .description('List models with prices')
    .option('--kind <kind>', Object.keys(kinds).join(', '))
    .option('--provider <maker>', 'Only one maker, such as openai, google or bytedance')
    .option('--json', 'Output as JSON')
    .action(async (options) => {
      const waiting = options.json || !process.stdout.isTTY ? undefined : spin('Fetching models…');
      try {
        const { data } = await makeClient().models.catalog();
        waiting?.stop();
        const models = data.models.filter((model) => (!options.kind || model.kind === options.kind) && (!options.provider || model.maker === options.provider));
        if (options.json) return jsonOut(models);
        if (!models.length) return console.log(c.warn('\n  No model matches that.\n'));
        const wide = Math.max(...models.map((model) => model.id.length));
        for (const [kind, title] of Object.entries(kinds)) {
          const group = models.filter((model) => model.kind === kind);
          if (!group.length) continue;
          section(`${title} (${group.length})`);
          for (const model of group)
            console.log(`  ${c.id(model.id.padEnd(wide))}  ${model.makerName.padEnd(10)}  ${c.dim([price(model), access[model.access]].filter(Boolean).join(', '))}`);
        }
        console.log(c.dim('\n  agc models show <id> for settings and how to call it\n'));
      } catch (error) {
        waiting?.stop();
        printError(error);
        process.exitCode = 1;
      }
    });

  cmd
    .command('show <id>')
    .description('Prices, settings and the endpoint of one model')
    .option('--json', 'Output as JSON')
    .action(async (id: string, options) => {
      try {
        const { data } = await makeClient().models.catalog();
        const model = data.models.find((item) => item.id === id);
        if (!model) throw new Error(`No model has the ID "${id}". Run \`agc models\` to see them.`);
        if (options.json) return jsonOut(model);
        section(`${model.name}  ${c.dim(model.makerName)}`);
        console.log(`  ${model.description}\n`);
        detail([
          ['ID', model.id], ['Kind', kinds[model.kind]], ['Access', access[model.access] || 'ready to use'],
          ['Context', model.contextWindow ? `${model.contextWindow.toLocaleString('en-US')} tokens` : undefined],
          ['Endpoint', `${model.endpoint.method} ${model.endpoint.path}`], ['Permission', model.endpoint.scope],
        ]);
        if (model.prices.length) {
          section('Price');
          detail(model.prices.map((item) => [item.label, `${usd(item.usd)} per ${item.unit}`]));
        }
        if (model.settings?.length) {
          section('Settings');
          detail(model.settings.map((item) => [item.key, [item.options?.map((option) => option.value).join(', ') ?? item.type, item.default !== undefined ? c.dim(`default ${String(item.default)}`) : ''].filter(Boolean).join('  ')]));
        }
        console.log();
      } catch (error) {
        printError(error);
        process.exitCode = 1;
      }
    });
  return cmd;
}
