import { describe, expect, it } from 'vitest';
import {
  INSTRUCTION_NODE_TYPE,
  ROLE_BOOT_PROMPT_COMPILED,
  ROLE_BOOT_PROMPT_SOURCE,
  ROLE_CHATBOT_CONVERSATION,
  ROLE_CHATBOT_PROMPT,
  ROLE_CHATBOT_STAGE,
  isCompiledBootPrompt,
  isInstructionNode,
  nodeClassOf,
} from './definition-nodes';
import { COMPILED_BOOT_PROMPT_TYPE } from './compiled-boot-prompt';

// The VALUES are pinned here against the server's (hadron-server src/lib/bootPrompt.ts at a77531eb), not derived.
describe('definition node vocabulary', () => {
  it('names the server values', () => {
    expect(INSTRUCTION_NODE_TYPE).toBe('system');
    expect(ROLE_BOOT_PROMPT_COMPILED).toBe('prompt.boot.compiled');
    expect(ROLE_BOOT_PROMPT_SOURCE).toBe('prompt.boot.source');
    expect([ROLE_CHATBOT_CONVERSATION, ROLE_CHATBOT_STAGE, ROLE_CHATBOT_PROMPT]).toEqual(['chatbot.conversation', 'chatbot.stage', 'chatbot.prompt']);
  });

  it('the instruction class is node type system and nothing else, tasks and processes included', () => {
    expect(isInstructionNode({ nodeType: 'system' })).toBe(true);
    for (const nodeType of ['info', 'task', 'process', 'record', 'chat-message', '', null, undefined]) {
      expect(isInstructionNode({ nodeType })).toBe(false);
      expect(nodeClassOf({ nodeType })).toBe('knowledge');
    }
    expect(nodeClassOf({ nodeType: 'system' })).toBe('instruction');
  });

  it('a compiled boot prompt is told apart by role, and still by the retired type', () => {
    expect(isCompiledBootPrompt({ nodeType: 'system', role: 'prompt.boot.compiled' })).toBe(true);
    expect(isCompiledBootPrompt({ nodeType: COMPILED_BOOT_PROMPT_TYPE, role: null })).toBe(true);
    expect(isCompiledBootPrompt({ nodeType: 'system', role: 'prompt.boot.source' })).toBe(false);
    expect(isCompiledBootPrompt({ nodeType: 'system', role: null })).toBe(false);
    // the legacy dotted role is a SOURCE to the server; it must not lock an editor
    expect(isCompiledBootPrompt({ nodeType: 'system', role: 'boot-prompt.compiled' })).toBe(false);
    expect(isCompiledBootPrompt({ nodeType: 'info', role: 'boot-prompt' })).toBe(false);
  });
});
