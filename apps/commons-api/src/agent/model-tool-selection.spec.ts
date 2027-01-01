import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import { MAX_MODEL_TOOLS, selectModelTools } from './model-tool-selection';
import { HOSTED_FREE_MAX_TOOLS } from '~/modules/model-provider/model-registry';

function tool(name: string, category = 'platform') {
  return {
    type: 'function' as const,
    function: {
      name,
      description: `${name} action`,
      parameters: { type: 'object', properties: {} },
    },
    category,
  };
}

describe('model tool selection', () => {
  it('retains revision tools when a canvas user says what to change without naming a file format', () => {
    const names = ['readCodeProject', 'writeCodeProjectFiles', 'addCanvasVersion',
      'createTextFile', 'createDocumentFile', 'editMedia', 'generateMedia', 'showInChat'];
    const tools = [...Array.from({ length: 15 }, (_, i) => tool('custom' + i, 'dynamic')), ...names.map(n => tool(n))];
    const edit = selectModelTools(tools, [], 'Change the second heading to Review', names.length, true);
    expect(edit.tools.map(t => t.function.name).sort()).toEqual([...names].sort());
    const read = selectModelTools(tools, [], 'Remember this and give the chat a title', 8, true);
    expect(read.tools.map(t => t.function.name)).toEqual(['readCodeProject']);
  });

  it('keeps chat retrieval available when configured tools fill the model budget', () => {
    const selected = selectModelTools([
      ...Array.from({ length: 140 }, (_, index) => tool(`customTool${index}`, 'dynamic')),
      tool('readUserChat', 'platform'), tool('listUserChats', 'platform'),
    ], [], 'Continue the chat from source session ID 571c946f-a62e-4b43-ae62-b58ca3803899. Read its transcript.', 4);
    expect(selected.tools.slice(0, 2).map((entry) => entry.function.name)).toEqual(['readUserChat', 'listUserChats']);
  });
  it('keeps local coding and configured tools when a broad catalog exceeds the provider limit', () => {
    const platform = Array.from({ length: 125 }, (_, index) =>
      tool(`platform_${index}`),
    );
    platform[124] = tool('search_library_item');
    const configured = tool('send_project_report', 'mcp');
    const local = Array.from({ length: 12 }, (_, index) =>
      tool(`cli_tool_${index}`),
    ) as ChatCompletionTool[];
    const selected = selectModelTools(
      [...platform, configured],
      local,
      'Search a library item and run local CLI tools',
    );

    expect(selected.tools.length + selected.localTools.length).toBe(
      MAX_MODEL_TOOLS,
    );
    expect(selected.omitted).toBe(10);
    expect(
      selected.tools.some(
        (entry) => entry.function.name === 'send_project_report',
      ),
    ).toBe(true);
    expect(
      selected.tools.some(
        (entry) => entry.function.name === 'search_library_item',
      ),
    ).toBe(true);
    expect(selected.localTools.map((entry) => entry.function.name)).toEqual(
      local.map((entry) => entry.function.name),
    );
  });

  it('does not bind the same function twice when a local tool overrides a platform tool', () => {
    const selected = selectModelTools(
      [tool('cli_read_file'), tool('search_library_item')],
      [tool('cli_read_file')] as ChatCompletionTool[],
      'Read a local file',
    );
    expect(
      [...selected.tools, ...selected.localTools].map(
        (entry) => entry.function.name,
      ),
    ).toEqual(['search_library_item', 'cli_read_file']);
  });

  it('keeps local CLI tools within the smaller hosted free catalog', () => {
    const local = Array.from({ length: 12 }, (_, index) =>
      tool(`cli_tool_${index}`),
    ) as ChatCompletionTool[];
    const platform = Array.from({ length: 40 }, (_, index) =>
      tool(`platform_${index}`),
    );
    platform[39] = tool('search_library_item');
    const selected = selectModelTools(
      platform,
      local,
      'Search a library item',
      HOSTED_FREE_MAX_TOOLS,
    );
    expect(selected.localTools).toHaveLength(12);
    expect(selected.tools.length + selected.localTools.length).toBe(
      HOSTED_FREE_MAX_TOOLS,
    );
    expect(
      selected.tools.some(
        (entry) => entry.function.name === 'search_library_item',
      ),
    ).toBe(true);
  });

  it('exposes goal creation only for an explicit goal request', () => {
    const available = [
      tool('createGoal', 'dynamic'),
      tool('updateGoalProgress', 'dynamic'),
      tool('recomputeGoalProgress', 'dynamic'),
      tool('listProjectChats'),
    ];
    const informational = selectModelTools(
      available,
      [],
      'Remember the launch date and give this chat a concise title.',
    );
    expect(informational.tools.map((entry) => entry.function.name)).toEqual([
      'listProjectChats',
    ]);
    expect(informational.omitted).toBe(3);

    const intentional = selectModelTools(
      available,
      [],
      'Create a goal to track the launch milestones.',
    );
    expect(intentional.tools.map((entry) => entry.function.name)).toEqual([
      'createGoal',
      'updateGoalProgress',
      'recomputeGoalProgress',
      'listProjectChats',
    ]);

    const progress = selectModelTools(
      available,
      [],
      'Update progress on the existing launch goal.',
    );
    expect(progress.tools.map((entry) => entry.function.name)).toEqual([
      'updateGoalProgress',
      'recomputeGoalProgress',
      'listProjectChats',
    ]);
  });

  it('does not turn an informational project message into a persistent task', () => {
    const available = [
      tool('createTask', 'dynamic'),
      tool('updateTaskProgress', 'dynamic'),
      tool('listProjectChats'),
    ];
    const informational = selectModelTools(
      available,
      [],
      'Remember the launch date and give this chat a concise title.',
    );
    expect(informational.tools.map((entry) => entry.function.name)).toEqual([
      'listProjectChats',
    ]);

    const intentional = selectModelTools(
      available,
      [],
      'Create a task to prepare the launch.',
    );
    expect(intentional.tools.map((entry) => entry.function.name)).toEqual([
      'createTask',
      'updateTaskProgress',
      'listProjectChats',
    ]);

    const dispatched = selectModelTools(
      available,
      [],
      '⫷⫷TASK_DISPATCH⫸⫸: Execute your pending tasks now.',
    );
    expect(dispatched.tools.map((entry) => entry.function.name)).toEqual([
      'updateTaskProgress',
      'listProjectChats',
    ]);
  });

  it('does not create a file just to remember a fact or title a chat', () => {
    const fileTools = [
      tool('createTextFile', 'files'),
      tool('createDocumentFile', 'files'),
      tool('createPresentationFile', 'files'),
      tool('createPdfFile', 'files'),
      tool('createSpreadsheetFile', 'files'),
    ];
    const informational = selectModelTools(
      [...fileTools, tool('listProjectChats')],
      [],
      'Remember the launch date and give this chat a concise title.',
    );
    expect(informational.tools.map((entry) => entry.function.name)).toEqual([
      'listProjectChats',
    ]);

    expect(
      selectModelTools(fileTools, [], 'Create a PDF summary.').tools.map(
        (entry) => entry.function.name,
      ),
    ).toHaveLength(fileTools.length);
    expect(
      selectModelTools(fileTools, [], 'Save the summary as a .txt file.').tools.map(
        (entry) => entry.function.name,
      ),
    ).toHaveLength(fileTools.length);
    for (const request of [
      'Write a short summary of this document.',
      'Give me a summary of this PDF.',
      'Remember this PDF and give the chat a title.',
    ]) {
      expect(selectModelTools(fileTools, [], request).tools).toEqual([]);
    }
  });

  it('keeps fact and title requests in the conversation', () => {
    const request =
      'For our blue cedar study, remember that the launch date is 12 November and the decision owner is Maya. Give this chat a concise title.';
    const selected = selectModelTools(
      [
        tool('writeKnowledgeDocument', 'dynamic'),
        tool('createSpace', 'platform'),
        tool('createTextFile', 'files'),
        tool('listProjectChats'),
        tool('readProjectChat'),
      ],
      [tool('cli_run_command'), tool('cli_read_file')] as ChatCompletionTool[],
      request,
    );
    expect(selected.tools.map((entry) => entry.function.name)).toEqual([
      'listProjectChats',
      'readProjectChat',
    ]);
    expect(selected.localTools.map((entry) => entry.function.name)).toEqual([
      'cli_read_file',
    ]);

    const explicit = selectModelTools(
      [tool('createSpace'), tool('writeKnowledgeDocument', 'dynamic')],
      [],
      'Create a Knowledge Space for the blue cedar study and give this chat a title.',
    );
    expect(explicit.tools).toHaveLength(2);
  });
});
