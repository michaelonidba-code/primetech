// Agent runtime: a model-agnostic tool loop that works with any provider, plus
// "council" mode, which runs several models in parallel and fuses their answers.
import { availableTools, TOOLS } from './tools.js';
import os from 'node:os';
import { truncate } from './util.js';

export const DEFAULT_AGENTS = {
  nexus: {
    id: 'nexus', name: 'Claude Prime', icon: '◉', model: '', tools: ['*'],
    system: 'You are Claude Prime, the orchestrating intelligence of a personal AI command center. ' +
      'Be decisive and precise. Break hard problems into steps, use tools to get facts instead of guessing, ' +
      'delegate to specialist agents when it helps, and verify results before reporting. ' +
      'Say plainly when something failed or is uncertain.',
  },
  researcher: {
    id: 'researcher', name: 'Researcher', icon: '◎', model: '', tools: ['http_get', 'ask_model', 'remember', 'recall', 'write_file'],
    system: 'You are a meticulous research agent. Gather evidence from sources, cross-check claims, cite URLs, ' +
      'and separate facts from inference.',
  },
  engineer: {
    id: 'engineer', name: 'Engineer', icon: '⬡', model: '', tools: ['list_files', 'read_file', 'write_file', 'shell', 'system_info'],
    system: 'You are a senior software engineer agent working inside the GodEye workspace. Read before you write, ' +
      'make small verifiable changes, run commands to check your work, and report exactly what changed.',
  },
  analyst: {
    id: 'analyst', name: 'Analyst', icon: '△', model: '', tools: ['read_file', 'write_file', 'list_files', 'ask_model', 'recall'],
    system: 'You are a data analyst agent. Inspect the data, state assumptions, compute carefully, ' +
      'and present findings with the numbers that support them.',
  },
};

const ACTION_RE = /```action\s*([\s\S]*?)```/;

function toolPrompt(tools) {
  return '\n\n## Tools\nYou can act in the world. To call a tool, reply with a short sentence of intent and then ONE fenced block:\n' +
    '```action\n{"tool": "<name>", "args": { ... }}\n```\n' +
    'Then stop and wait: the result comes back as a message starting with OBSERVATION. ' +
    'When you have the final answer, reply normally with no action block.\nTOOLS:\n' +
    tools.map((t) => `- ${t.name} ${t.args}: ${t.desc}`).join('\n');
}

export function makeAgentRunner(core) {
  const { cfg, providers, agents } = core;

  /**
   * Run an agent until it answers or hits maxSteps.
   * onEvent receives { type: 'token'|'tool'|'observation'|'step', ... }.
   */
  async function runAgent({ agentId = 'nexus', task, history = [], onEvent = () => {}, signal, depth = 0,
    maxSteps = cfg.missions.maxStepsPerCycle, source = 'console', model: modelOverride }) {
    const agent = agents.data.agents[agentId];
    if (!agent) throw new Error(`Unknown agent "${agentId}"`);
    const model = modelOverride || agent.model || cfg.defaultModel;
    const tools = availableTools(cfg, agent.tools);
    const system = agent.system + (tools.length ? toolPrompt(tools) : '') +
      `\n\nCurrent time: ${new Date().toISOString()}. Workspace files live under the GodEye workspace directory.` +
      (cfg.control?.full && tools.some((t) => t.name === 'shell')
        ? `\n\nFULL CONTROL IS ON: you may operate this computer (${process.platform}, home folder ${os.homedir()}). Run commands with shell, ` +
          'open apps, files and sites with open, and use absolute paths with the file tools. Act, check the result, and report what you changed. ' +
          'Destructive commands (formatting, deleting whole drives, shutting down) still need the operator\'s approval.' : '') +
      (core.vault && tools.some((t) => t.gate === 'files') ? core.vault.context() : '');
    const messages = [...history, { role: 'user', content: task }];
    const ctx = { ...core, signal, depth, source, onEvent, runAgent };

    for (let step = 1; step <= maxSteps; step++) {
      if (signal?.aborted) throw new Error('Aborted');
      onEvent({ type: 'step', step, model });
      let reply = '';
      for await (const t of providers.stream(model, { system, messages, signal })) {
        reply += t;
        onEvent({ type: 'token', text: t });
      }
      const m = reply.match(ACTION_RE);
      if (!m) return { answer: reply.trim(), steps: step, messages: [...messages, { role: 'assistant', content: reply }] };

      messages.push({ role: 'assistant', content: reply.slice(0, m.index + m[0].length) });
      let observation;
      try {
        const call = JSON.parse(m[1]);
        const tool = tools.find((t) => t.name === call.tool);
        if (!tool) throw new Error(`Tool "${call.tool}" is not available. Available: ${tools.map((t) => t.name).join(', ')}`);
        onEvent({ type: 'tool', tool: call.tool, args: call.args || {} });
        observation = await TOOLS[call.tool].run(call.args || {}, ctx);
      } catch (e) {
        observation = `ERROR: ${e.message}`;
      }
      observation = truncate(observation, 24000);
      onEvent({ type: 'observation', text: observation });
      messages.push({ role: 'user', content: `OBSERVATION:\n${observation}` });
    }
    const answer = await providers.complete(model, {
      system, signal, plain: true,
      messages: [...messages, { role: 'user', content: 'Step limit reached. Give your best final answer now, without tools, and list what remains unfinished.' }],
    });
    return { answer: answer.trim(), steps: maxSteps, messages };
  }

  /** Ask several models at once, then have a fusion model merge the answers. */
  async function runCouncil({ models, messages, fusionModel, onEvent = () => {}, signal }) {
    const answers = await Promise.all(models.map(async (ref) => {
      let text = '';
      try {
        for await (const t of providers.stream(ref, { messages, signal })) {
          text += t;
          onEvent({ type: 'lane', model: ref, text: t });
        }
      } catch (e) {
        text = `[error: ${e.message}]`;
        onEvent({ type: 'lane', model: ref, text: `\n${text}` });
      }
      onEvent({ type: 'lane-done', model: ref });
      return { model: ref, text };
    }));
    const question = messages[messages.length - 1].content;
    const system = 'You are the FUSION CORE. Several AI models answered the same request. Produce the single best answer: ' +
      'keep what is correct and well-supported, resolve contradictions explicitly, drop errors, and briefly note any real disagreement.';
    const prompt = `REQUEST:\n${question}\n\n` + answers.map((a, i) => `--- ANSWER ${i + 1} (${a.model}) ---\n${a.text}`).join('\n\n');
    let fused = '';
    for await (const t of providers.stream(fusionModel || cfg.defaultModel, { system, messages: [{ role: 'user', content: prompt }], signal })) {
      fused += t;
      onEvent({ type: 'token', text: t });
    }
    return { answers, answer: fused };
  }

  return { runAgent, runCouncil };
}
